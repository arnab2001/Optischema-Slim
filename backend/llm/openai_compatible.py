"""
Providers that speak the OpenAI chat-completions API at their own base URL.

DeepSeek and Gemini both do, so one client covers them and Gemini needs no extra SDK.
"""

import json
import logging
from typing import Any, Dict, Optional

import openai

from .base import LLMProvider

logger = logging.getLogger(__name__)


class OpenAICompatibleProvider(LLMProvider):
    label = "OpenAI-compatible"
    provider_id = "openai-compatible"
    base_url = ""
    default_model = ""

    def __init__(self, api_key: str, model: Optional[str] = None):
        self.api_key = api_key
        self.model = model or self.default_model
        self.client = None
        if self.api_key:
            self.client = openai.AsyncOpenAI(api_key=self.api_key, base_url=self.base_url)
            logger.info("[%s] Initialized with model: %s", self.label, self.model)

    @property
    def name(self) -> str:
        return self.provider_id

    @property
    def model_name(self) -> str:
        return self.model

    def _usage(self, response) -> Optional[Dict[str, Any]]:
        u = getattr(response, "usage", None)
        if not u:
            return None
        logger.info("[%s] Token usage: prompt=%s, completion=%s, total=%s, model=%s",
                    self.label, u.prompt_tokens, u.completion_tokens, u.total_tokens, self.model)
        return {"prompt_tokens": u.prompt_tokens, "completion_tokens": u.completion_tokens,
                "total_tokens": u.total_tokens, "model": self.model, "provider": self.provider_id}

    def _failure(self, error: Exception) -> str:
        text = str(error)
        if "429" in text or "quota" in text.lower():
            return f"Rate limited by {self.label}. Wait a moment and try again, or raise your API quota."
        return f"Error communicating with {self.label}: {text}"

    @staticmethod
    def _parse(content: Optional[str]) -> Dict[str, Any]:
        """The model's JSON object. Some models fence JSON in markdown despite json_object mode;
        a blocked or empty reply has no content at all."""
        text = (content or "").strip()
        if text.startswith("```"):
            text = text.strip("`").removeprefix("json").strip()
        result = json.loads(text)
        if not isinstance(result, dict):
            raise ValueError("expected a JSON object")
        return result

    async def _json_completion(self, prompt: str):
        return await self.client.chat.completions.create(
            model=self.model,
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"},
            temperature=0.1,
        )

    async def generate(self, prompt: str, max_tokens: int = 512) -> str:
        if not self.client:
            return f"Error: {self.label} client not initialized. Check the API key."
        try:
            response = await self.client.chat.completions.create(
                model=self.model, messages=[{"role": "user", "content": prompt}], max_tokens=max_tokens)
            return response.choices[0].message.content
        except Exception as e:
            logger.error("%s generate failed: %s", self.label, e)
            return f"Error: {e}"

    async def analyze(self, prompt: str) -> Dict[str, Any]:
        if not self.client:
            return {"category": "ADVISORY", "sql": None, "confidence": 0.0,
                    "reasoning": f"{self.label} client not initialized. Check the API key in Settings."}
        try:
            response = await self._json_completion(prompt)
        except Exception as e:
            logger.error("%s analysis failed: %s", self.label, e)
            return {"category": "ADVISORY", "reasoning": self._failure(e), "sql": None, "confidence": 0.0}

        content = response.choices[0].message.content
        token_usage = self._usage(response)
        try:
            result = self._parse(content)
        except ValueError:  # JSONDecodeError is a ValueError
            logger.warning("Failed to parse %s response as JSON: %s", self.label, (content or "")[:200])
            return {"category": "ADVISORY", "reasoning": content or f"{self.label} returned an empty response.",
                    "sql": None, "confidence": 0.0 if not content else 0.5}
        parsed = {
            "category": result.get("category", "ADVISORY"),
            "reasoning": result.get("reasoning", ""),
            "sql": result.get("sql"),
            "confidence": result.get("confidence", 0.7),
        }
        if token_usage:
            parsed["_token_usage"] = token_usage
        return parsed

    async def complete(self, prompt: str) -> Dict[str, Any]:
        """Raw JSON completion: the model's object as returned, plus token usage."""
        if not self.client:
            return {"error": f"{self.label} client not initialized."}
        try:
            response = await self._json_completion(prompt)
            result = self._parse(response.choices[0].message.content)
        except ValueError:
            logger.warning("Failed to parse %s response as JSON", self.label)
            return {"error": "Failed to parse response as JSON"}
        except Exception as e:
            logger.error("%s completion failed: %s", self.label, e)
            return {"error": self._failure(e)}
        usage = self._usage(response)
        if usage:
            result["_token_usage"] = usage
        return result


class DeepSeekProvider(OpenAICompatibleProvider):
    label = "DeepSeek"
    provider_id = "deepseek"
    base_url = "https://api.deepseek.com/v1"
    default_model = "deepseek-chat"


class GeminiProvider(OpenAICompatibleProvider):
    label = "Gemini"
    provider_id = "gemini"
    base_url = "https://generativelanguage.googleapis.com/v1beta/openai/"
    default_model = "gemini-2.0-flash"
