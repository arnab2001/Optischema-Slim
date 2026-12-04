"use client";

import { useState } from "react";
import { ShoppingCart, X, Trash2, Play, Download, ChevronUp, ChevronDown, AlertTriangle } from "lucide-react";
import { useCartStore, CartItem } from "@/store/cartStore";
import { toast } from "sonner";

export function OptimizationCart() {
    const { items, removeItem, clearCart, totalEstimatedImprovement } = useCartStore();
    const [isOpen, setIsOpen] = useState(false);
    const [isApplying, setIsApplying] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    const handleApplyAll = async () => {
        setShowConfirm(false);
        setIsApplying(true);

        try {
            // Sync cart to backend first
            for (const item of items) {
                await fetch(`${apiUrl}/api/cart/add`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        item: {
                            id: item.id,
                            type: item.type,
                            sql: item.sql,
                            description: item.description,
                            table: item.table,
                            estimated_improvement: item.estimatedImprovement,
                            source: item.source,
                        },
                    }),
                });
            }

            const res = await fetch(`${apiUrl}/api/cart/apply`, {
                method: "POST",
            });

            const data = await res.json();
            if (data.success) {
                toast.success(`Applied ${data.applied} optimizations successfully`);
                clearCart();
                setIsOpen(false);
            } else {
                toast.error(data.detail || "Apply failed");
            }
        } catch (e) {
            toast.error("Failed to apply optimizations");
        } finally {
            setIsApplying(false);
        }
    };

    const handleExport = async () => {
        try {
            // Sync cart to backend
            // Clear backend cart first to avoid stale items
            await fetch(`${apiUrl}/api/cart/clear`, {
                method: "POST",
            });

            for (const item of items) {
                await fetch(`${apiUrl}/api/cart/add`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        item: {
                            id: item.id,
                            type: item.type,
                            sql: item.sql,
                            description: item.description,
                            table: item.table,
                            estimated_improvement: item.estimatedImprovement,
                            source: item.source,
                        },
                    }),
                });
            }

            const res = await fetch(`${apiUrl}/api/cart/export`);
            if (!res.ok) {
                toast.error("Export failed");
                return;
            }

            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `optischema_migration_${new Date().toISOString().replace(/[:.]/g, "")}.sql`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success("Migration script exported");
        } catch (e) {
            toast.error("Export failed");
        }
    };

    const getTypeBadgeColor = (type: string) => {
        switch (type) {
            case "index": return "bg-[var(--wb-accent-weak)] text-[var(--wb-accent-text)]";
            case "rewrite": return "bg-[var(--wb-raised)] text-[var(--wb-text)]";
            case "drop": return "bg-[var(--wb-negative-weak)] text-[var(--wb-negative)]";
            default: return "bg-[var(--wb-raised)] text-[var(--wb-muted)]";
        }
    };

    if (items.length === 0) return null;

    return (
        <div className="fixed bottom-6 right-6 z-50">
            {/* Expanded Panel */}
            {isOpen && (
                <div className="mb-3 w-96 rounded-xl shadow-[var(--wb-shadow-pop)] border overflow-hidden bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    {/* Panel Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--wb-border)] bg-[var(--wb-raised)]">
                        <div className="flex items-center gap-2">
                            <ShoppingCart className="w-4 h-4 text-[var(--wb-accent-text)]" />
                            <span className="text-sm font-bold text-[var(--wb-text)]">
                                Optimization Cart
                            </span>
                            <span className="text-xs text-[var(--wb-faint)]">({items.length})</span>
                        </div>
                        <button
                            onClick={() => setIsOpen(false)}
                            className="wb-icon-control size-6"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Items List */}
                    <div className="max-h-72 overflow-y-auto">
                        {items.map((item) => (
                            <div
                                key={item.id}
                                className="flex items-start gap-3 px-4 py-3 border-b last:border-b-0 border-[var(--wb-border)] hover:bg-[var(--wb-raised)]"
                            >
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${getTypeBadgeColor(item.type)}`}>
                                            {item.type}
                                        </span>
                                        {item.estimatedImprovement != null && item.estimatedImprovement > 0 && (
                                            <span className="text-[10px] text-[var(--wb-positive)] font-bold">
                                                +{item.estimatedImprovement}%
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs truncate text-[var(--wb-text)]">
                                        {item.description}
                                    </p>
                                    <p className="text-[10px] font-mono truncate mt-0.5 text-[var(--wb-muted)]">
                                        {item.sql}
                                    </p>
                                </div>
                                <button
                                    onClick={() => removeItem(item.id)}
                                    className="p-1 text-[var(--wb-faint)] hover:text-[var(--wb-negative)] transition-colors flex-shrink-0"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* Summary & Actions */}
                    <div className="px-4 py-3 border-t space-y-3 border-[var(--wb-border)] bg-[var(--wb-raised)]">
                        {totalEstimatedImprovement() > 0 && (
                            <div className="text-xs text-[var(--wb-muted)]">
                                Total estimated improvement: <span className="font-bold text-[var(--wb-positive)]">+{totalEstimatedImprovement()}%</span>
                            </div>
                        )}

                        {/* Confirmation Dialog */}
                        {showConfirm && (
                            <div className="p-3 rounded-lg bg-[var(--wb-heat-weak)]">
                                <div className="flex items-start gap-2 mb-2">
                                    <AlertTriangle className="w-4 h-4 text-[var(--wb-heat)] flex-shrink-0 mt-0.5" />
                                    <p className="text-xs text-[var(--wb-text)]">
                                        This will execute {items.length} SQL statement{items.length > 1 ? "s" : ""} in a single transaction on your connected database. Are you sure?
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        onClick={handleApplyAll}
                                        disabled={isApplying}
                                        className="wb-primary flex-1 justify-center text-xs"
                                    >
                                        {isApplying ? (
                                            <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                        ) : (
                                            <Play className="w-3 h-3" />
                                        )}
                                        Confirm Apply
                                    </button>
                                    <button
                                        onClick={() => setShowConfirm(false)}
                                        className="wb-control text-xs"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}

                        {!showConfirm && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setShowConfirm(true)}
                                    className="wb-primary flex-1 justify-center text-xs"
                                >
                                    <Play className="w-3.5 h-3.5" />
                                    Apply All
                                </button>
                                <button
                                    onClick={handleExport}
                                    className="wb-control text-xs"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    Export SQL
                                </button>
                                <button
                                    onClick={() => { clearCart(); setIsOpen(false); }}
                                    className="wb-icon-control text-[var(--wb-negative)] hover:text-[var(--wb-negative)] hover:bg-[var(--wb-negative-weak)]" aria-label="Clear cart"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Floating Cart Button */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="wb-primary relative w-14 h-14 !rounded-full justify-center shadow-[var(--wb-shadow-pop)]"
            >
                {isOpen ? (
                    <ChevronDown className="w-6 h-6" />
                ) : (
                    <ShoppingCart className="w-6 h-6" />
                )}
                {/* Count Badge */}
                {!isOpen && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-[var(--wb-text)] text-[var(--wb-surface)] text-[10px] font-bold rounded-full flex items-center justify-center">
                        {items.length}
                    </span>
                )}
            </button>
        </div>
    );
}
