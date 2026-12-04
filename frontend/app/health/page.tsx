"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { HealthDoctor } from "@/components/health/health-doctor";
import { SchemaHealth } from "@/components/health/schema-health";
import { UnusedIndexes } from "@/components/health/unused-indexes";
import { useConnectionStore } from "@/store/connectionStore";
import { Database } from "lucide-react";

const tabs = [
    {id: "runtime", label: "Runtime", hint: "Settings, waits and workload pressure"},
    {id: "schema", label: "Schema design", hint: "Keys, types and table structure"},
    {id: "indexes", label: "Indexes", hint: "Unused, duplicate and missing indexes"},
] as const;
type Tab = typeof tabs[number]["id"];

export default function HealthPage() {
    const { isConnected } = useConnectionStore();
    const [activeTab, setActiveTab] = useState<Tab>("runtime");

    return (
        <div className="wb-page mx-auto max-w-6xl space-y-4">
            <header>
                <h1 className="wb-title">Health &amp; maintenance</h1>
                <p className="wb-muted mt-1 text-[13px]">Findings that slow every query, not just one: configuration, schema shape and index upkeep.</p>
            </header>

            {!isConnected ? (
                <div className="wb-surface flex flex-col items-center px-6 py-14 text-center">
                    <Database className="wb-faint mb-3 size-5" strokeWidth={1.75} aria-hidden="true" />
                    <p className="text-sm font-medium">No database connected</p>
                    <p className="wb-muted mb-4 mt-1 text-[13px]">Health checks read catalog and statistics views on the connected database.</p>
                    <Link to="/" className="wb-primary">Connect a database</Link>
                </div>
            ) : (
                <>
                    <div className="flex gap-1 border-b wb-rule" role="tablist" aria-label="Health areas">
                        {tabs.map(tab => (
                            <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
                                title={tab.hint} onClick={() => setActiveTab(tab.id)}
                                className={`-mb-px h-9 border-b-2 px-3 text-[13px] font-medium transition-colors ${activeTab === tab.id
                                    ? "border-[var(--wb-accent)] text-[var(--wb-text)]"
                                    : "border-transparent text-[var(--wb-muted)] hover:text-[var(--wb-text)]"}`}>
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <div key={activeTab} className="wb-enter" role="tabpanel">
                        {activeTab === "runtime" ? <HealthDoctor /> : activeTab === "schema" ? <SchemaHealth /> : <UnusedIndexes />}
                    </div>
                </>
            )}
        </div>
    );
}
