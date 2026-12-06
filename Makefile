# OptiSchema Slim Makefile
# Commands for local development and Docker operations

.PHONY: help dev dev-backend dev-frontend install lock docker-up docker-down clean logs showcase showcase-down

# The pinned backend dependencies build on Python 3.11. Override with PYTHON=/path/to/python3.11.
PYTHON ?= python3.11

help: ## Show this help message
	@echo "OptiSchema Slim - Local-First PostgreSQL Optimization"
	@echo ""
	@echo "Available commands:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies for Backend and Frontend
	@echo "📦 Installing Backend dependencies..."
	cd backend && $(PYTHON) -m venv venv && ./venv/bin/pip install --require-hashes --no-deps -r requirements-dev.lock
	@echo "📦 Installing Frontend dependencies..."
	cd frontend && npm ci --legacy-peer-deps
	@echo "✅ Dependencies installed!"

lock: ## Recompile backend/requirements*.lock after editing requirements*.txt (needs uv)
	cd backend && uv pip compile requirements.txt --universal --python-version 3.11 --generate-hashes --custom-compile-command "make lock" -o requirements.lock -q
	cd backend && uv pip compile requirements.txt requirements-dev.txt --universal --python-version 3.11 --generate-hashes --custom-compile-command "make lock" -o requirements-dev.lock -q

dev-backend: ## Run Backend locally (FastAPI)
	@echo "🚀 Starting Backend on http://localhost:8080..."
	cd backend && ./venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8080 --reload

dev-frontend: ## Run Frontend locally (Vite, proxies /api to :8080)
	@echo "🚀 Starting Frontend on http://localhost:5173..."
	cd frontend && npm run dev

dev: ## Run both Backend and Frontend (requires make -j)
	@echo "🚀 Starting OptiSchema Development Environment..."
	@make -j 2 dev-backend dev-frontend

showcase: ## Start the showcase demo (seeded data, live traffic, locks) on http://127.0.0.1:8090
	docker compose -f docker-compose.showcase.yml up -d --build
	@echo "Showcase starting on http://127.0.0.1:$${SHOWCASE_PORT:-8090} (first start seeds data for a few minutes). See demo/showcase.md."

showcase-down: ## Stop the showcase demo (add -v by hand to delete its data)
	docker compose -f docker-compose.showcase.yml down

docker-up: ## Start services with Docker Compose
	@echo "🐳 Starting Docker services..."
	docker compose up -d --build
	@echo "✅ Services started!"
	@echo "📊 OptiSchema: http://localhost:8099"

docker-down: ## Stop Docker services
	@echo "🛑 Stopping Docker services..."
	docker compose down
	@echo "✅ Services stopped!"

logs: ## Show Docker logs
	docker compose logs -f

clean: ## Clean up artifacts and caches
	@echo "🧹 Cleaning up..."
	find . -type d -name "__pycache__" -exec rm -rf {} +
	find . -type d -name ".pytest_cache" -exec rm -rf {} +
	@echo "✅ Cleanup completed!"