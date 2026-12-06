import type * as React from "react";

'use client'

import { ArrowRight, CheckCircle2, Zap, Shield, Activity, Cpu, Terminal, Github, ArrowUpRight, Check, Database, Copy, BarChart3, Network } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'

export default function LandingPage() {
  const scrollToQuickstart = (e: React.MouseEvent) => {
    e.preventDefault()
    const element = document.getElementById('quickstart')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-slate-900 selection:bg-indigo-500/20 selection:text-indigo-900 font-sans overflow-x-hidden">
      {/* Noise Overlay */}
      <div className="fixed inset-0 z-[9999] pointer-events-none opacity-[0.03] mix-blend-multiply"
        style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }}
      />

      {/* 1. Dynamic Background Grid with Beams */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-slate-50">

        {/* Base Grid - Increased Opacity */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]" />

        {/* Radial Spotlight */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_800px_at_50%_200px,#C9EBFF,transparent)] opacity-20" />

        {/* Accent Patches (Restored) */}
        <div className="absolute left-0 right-0 top-0 -z-10 m-auto h-[310px] w-[310px] rounded-full bg-blue-400 opacity-20 blur-[100px]"></div>
        <div className="absolute right-0 bottom-0 -z-10 h-[310px] w-[310px] rounded-full bg-indigo-400 opacity-20 blur-[100px]"></div>

        {/* THE NEW BEAMS: Animated flowing lines */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-[20%] left-0 h-[1px] w-full animate-beam-horizontal bg-gradient-to-r from-transparent via-blue-400/50 to-transparent" />
          <div className="absolute top-[40%] left-0 h-[1px] w-full animate-beam-horizontal delay-1000 bg-gradient-to-r from-transparent via-indigo-400/50 to-transparent" />
          <div className="absolute top-0 left-[20%] w-[1px] h-full animate-beam-vertical delay-500 bg-gradient-to-b from-transparent via-blue-400/50 to-transparent" />
          <div className="absolute top-0 left-[80%] w-[1px] h-full animate-beam-vertical delay-2000 bg-gradient-to-b from-transparent via-indigo-400/50 to-transparent" />
        </div>

        {/* Vignette */}
        <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent" />
      </div>

      {/* Navigation */}
      <nav className="fixed w-full top-0 z-50 transition-all duration-300 border-b border-white/10 bg-white/50 backdrop-blur-md supports-[backdrop-filter]:bg-white/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="cursor-default">
              <OptiSchemaLogo />
            </div>
            <div className="flex items-center gap-4">
              <a
                href="https://github.com/arnab2001/Optischema-Slim"
                target="_blank"
                className="hidden sm:flex items-center group border border-slate-200 rounded-md overflow-hidden h-8"
              >
                <div className="px-3 py-2 bg-slate-50 text-xs font-medium text-slate-600 group-hover:bg-slate-100 border-r border-slate-200 transition-colors flex items-center gap-2">
                  <Github className="w-3.5 h-3.5" />
                  Star
                </div>
                <div className="px-2 py-2 bg-white text-xs font-mono text-slate-500">
                  :) {/* Static for now, or fetch dynamically */}
                </div>
              </a>
              <button
                onClick={scrollToQuickstart}
                className="group relative shrink-0 whitespace-nowrap px-3 sm:px-5 py-2 bg-slate-900 text-white rounded-lg overflow-hidden transition-all hover:shadow-[0_0_20px_-5px_rgba(0,0,0,0.3)]"
              >
                <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-shimmer" />
                <span className="relative text-sm font-medium flex items-center gap-2">
                  Get started <ArrowUpRight className="hidden sm:block w-3 h-3 opacity-50" />
                </span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-16 md:pt-32 md:pb-24 text-center">

        {/* Animated Badge */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-slate-200 shadow-sm text-slate-600 text-xs font-medium mb-8 animate-fade-in-up hover:border-blue-300 transition-colors cursor-default">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
          </span>
          Open source · MIT · Self-hosted
        </div>

        <h1 className="max-w-5xl mx-auto text-5xl md:text-7xl font-bold text-slate-900 mb-8 tracking-tight leading-[1.1]">
          The <ShimmerText text="Local-First" /> Doctor<br /> for your PostgreSQL.
        </h1>

        <p className="max-w-3xl mx-auto text-lg md:text-xl font-medium text-slate-600 mb-4 leading-relaxed">
          For Backend Engineers and DBAs who want faster Postgres without the cloud security risk.
        </p>

        <p className="max-w-2xl mx-auto text-xl text-slate-500 mb-10 leading-relaxed">
          Debug queries, verify indexes with HypoPG, and optimize performance using local LLMs.
          <span className="text-slate-900 font-medium"> Zero data egress with local models.</span>
        </p>

        {/* Symmetrical Social Proof / Result Badge */}
        <div className="flex justify-center my-8 animate-fade-in-up delay-200">
          <LiveBenchmarkPill />
        </div>

        <div className="flex flex-col items-center gap-8">
          <div className="flex flex-col sm:flex-row gap-5 justify-center items-center mt-2 mb-8 animate-fade-in-up delay-100">

            {/* 1. Primary: The "Liquid Shimmer" Button */}
            <button
              onClick={scrollToQuickstart}
              className="group relative inline-flex h-12 items-center justify-center overflow-hidden rounded-xl bg-blue-600 px-8 font-medium text-white shadow-[0_4px_14px_0_rgba(37,99,235,0.39)] transition-all duration-300 hover:bg-blue-700 hover:scale-[1.02] hover:shadow-[0_6px_20px_rgba(37,99,235,0.23)] focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2"
            >
              {/* The Shimmer Effect */}
              <span className="absolute inset-0 flex h-full w-full -translate-x-full animate-[shimmer_2.5s_infinite] bg-gradient-to-r from-transparent via-white/25 to-transparent group-hover:animate-none" />

              <span className="relative flex items-center gap-2">
                <Terminal className="w-4 h-4" />
                <span>Run the demo</span>
                <ArrowRight className="w-3 h-3 opacity-70 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </button>

            {/* 2. Secondary: The "Terminal Source" Button */}
            {/* 2. Secondary: The "Terminal Source" Button */}
            {/* 2. Secondary: The "Docker Pull" Button */}
            <DockerPullButton />
          </div>

          {/* Ecosystem Strip */}
          <div className="mt-2 mb-6 flex flex-col items-center gap-4 animate-fade-in-up delay-200">
            <p className="text-xs font-semibold tracking-widest text-slate-400 uppercase">
              Works seamlessly with
            </p>
            <div className="flex items-center gap-8 opacity-50 grayscale hover:grayscale-0 transition-all duration-500">
              {/* Simple Text Logos (Or use SVGs if you have them) */}
              <span className="text-lg font-bold text-slate-600 flex items-center gap-2">
                PostgreSQL
              </span>
              <span className="text-lg font-bold text-slate-600 flex items-center gap-2">
                Docker
              </span>
              <span className="text-lg font-bold text-slate-600 flex items-center gap-2">
                Supabase
              </span>
              <span className="text-lg font-bold text-slate-600 flex items-center gap-2">
                Neon
              </span>
              <span className="text-lg font-bold text-slate-600 flex items-center gap-2">
                Kubernetes
              </span>
            </div>
          </div>

          {/* Safety Strip */}
          <div className="flex items-center gap-4 text-xs font-medium text-slate-500 animate-fade-in-up delay-100">
            <span className="flex items-center gap-1"><Shield className="w-3 h-3" /> Read-only default</span>
            <span className="text-slate-300">•</span>
            <span className="flex items-center gap-1"><Shield className="w-3 h-3" /> No data egress without cloud AI</span>
            <span className="text-slate-300">•</span>
            <span className="flex items-center gap-1"><Zap className="w-3 h-3" /> Works with pg_stat_statements</span>
          </div>


        </div>
      </section>

      {/* Bento Grid Features */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

          <SpotlightCard className="md:col-span-2">
            <div className="relative z-10 h-full flex flex-col justify-between">
              <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mb-6 text-blue-600 border border-blue-100">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-2xl font-bold mb-3 text-slate-900">Simulation-First Architecture</h3>
                <p className="text-slate-500 text-lg leading-relaxed max-w-md">
                  Don't guess. We use <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-mono text-sm">hypopg</code> to create virtual indexes and verify cost reductions before you ever touch production.
                </p>
              </div>
              {/* Decorative Abstract Graph */}
              <div className="absolute right-0 bottom-0 w-1/3 h-24 opacity-90">
                <div className="flex items-end justify-end gap-1 h-full pr-6 pb-6">
                  {/* High Cost / Before */}
                  <div className="w-4 bg-red-400/80 rounded-t-sm" style={{ height: '85%' }}></div>
                  <div className="w-4 bg-red-300/80 rounded-t-sm" style={{ height: '65%' }}></div>
                  <div className="w-4 bg-slate-300/80 rounded-t-sm" style={{ height: '45%' }}></div>
                  {/* Low Cost / After */}
                  <div className="w-4 bg-green-500 rounded-t-sm" style={{ height: '20%' }}></div>
                  <div className="w-4 bg-blue-600 rounded-t-sm" style={{ height: '15%' }}></div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          <SpotlightCard className="bg-[#0F172A] border-slate-800 group">
            <div className="relative z-10">
              <Shield className="w-10 h-10 text-emerald-400 mb-6" />
              <h3 className="text-xl font-bold mb-2 text-slate-900">Offline Capable</h3>
              <p className="text-slate-500 mb-6">
                With Ollama or with AI turned off, your schema and queries never leave your machine. Perfect for strict NDAs.
              </p>
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400/80 bg-emerald-400/10 w-fit px-2 py-1 rounded border border-emerald-400/20">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></div>
                localhost:5432
              </div>
            </div>
          </SpotlightCard>

          <SpotlightCard>
            <Cpu className="w-10 h-10 text-indigo-600 mb-6" />
            <h3 className="text-xl font-bold mb-2 text-slate-900">Model Agnostic</h3>
            <p className="text-slate-500 mb-4">
              Run local models with Ollama, or bring your own keys:
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-600 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-default group-hover:bg-slate-200 transition-colors">
                <Zap className="w-3 h-3 text-slate-500" /> OpenAI
              </span>
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-600 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-default group-hover:bg-slate-200 transition-colors">
                <Activity className="w-3 h-3 text-slate-500" /> DeepSeek
              </span>
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-600 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-default group-hover:bg-slate-200 transition-colors">
                <Cpu className="w-3 h-3 text-slate-500" /> Gemini
              </span>
            </div>
          </SpotlightCard>

          {/* Zero Config Card-Fixed Whitespace */}
          <SpotlightCard className="md:col-span-2 bg-gradient-to-br from-indigo-50/50 to-blue-50/50 flex flex-col justify-center">
            <div className="flex flex-col md:flex-row items-center gap-8 h-full">
              <div className="flex-1">
                <h3 className="text-2xl font-bold mb-3 text-slate-900">Zero-Config Connection</h3>
                <p className="text-slate-600 text-lg">
                  Paste your connection string. We auto-detect stats extensions and configure the pipeline instantly.
                </p>
              </div>

              {/* Visual Filler for Whitespace */}
              <div className="w-full md:w-auto bg-white p-4 rounded-xl shadow-sm border border-slate-200/60 flex flex-col gap-3 min-w-[300px] transform md:-rotate-1 hover:rotate-0 transition-transform duration-300">
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-2 h-2 rounded-full bg-slate-300"></div>
                  <span className="text-[10px] uppercase font-bold text-slate-500">Connection String</span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded p-2 flex items-center gap-2">
                  <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                  <code className="text-xs font-mono text-slate-500 truncate">postgres://user:***@localhost:5432/db</code>
                </div>
                <div className="flex justify-between items-center mt-1">
                  <span className="text-[10px] text-slate-500">Auto-detecting...</span>
                  <span className="text-[10px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Check className="w-3 h-3" /> Ready
                  </span>
                </div>
              </div>
            </div>
          </SpotlightCard>

        </div>
      </section>

      {/* Feature Showcase Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 bg-white border-y border-slate-100">
        <div className="text-center mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-600 text-xs font-medium mb-4">
            <Zap className="w-3 h-3" /> Powerful Features
          </div>
          <h2 className="text-3xl md:text-5xl font-bold text-slate-900 mb-4">Everything you need to optimize.</h2>
          <p className="text-slate-500 max-w-2xl mx-auto text-lg">
            A complete toolkit for PostgreSQL performance analysis, running entirely on your local machine.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-32">
          <div className="space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-orange-100 flex items-center justify-center text-orange-600">
                <Activity className="w-5 h-5" />
              </div>
              <h3 className="text-2xl font-bold text-slate-900">Slow Query Analysis</h3>
            </div>
            <p className="text-slate-600 text-lg leading-relaxed">
              Instantly identify performance bottlenecks. Our AI analyzes execution plans and visualizes cost distribution, highlighting the exact nodes slowing you down.
            </p>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Visual breakdown of query costs</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Automatic bottleneck detection</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Natural language explanations</span>
              </li>
            </ul>
          </div>
          <div className="relative group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-tr from-orange-500/20 to-rose-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500 opacity-60"></div>
            <img
              src="screenshots/feature-slow-query.png"
              alt="Slow Query Analysis"
              className="relative rounded-2xl shadow-2xl border border-slate-200 transform transition-transform duration-500 group-hover:rotate-y-2 group-hover:scale-[1.02]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-32">
          <div className="order-2 lg:order-1 relative group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-bl from-blue-500/20 to-indigo-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500 opacity-60"></div>
            <img
              src="screenshots/feature-index.png"
              alt="Hypothetical Indexing"
              className="relative rounded-2xl shadow-2xl border border-slate-200 transform transition-transform duration-500 group-hover:-rotate-y-2 group-hover:scale-[1.02]"
            />
          </div>
          <div className="order-1 lg:order-2 space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600">
                <Database className="w-5 h-5" />
              </div>
              <h3 className="text-2xl font-bold text-slate-900">Hypothetical Indexing</h3>
            </div>
            <p className="text-slate-600 text-lg leading-relaxed">
              Test indexes without creating them. Using <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-mono text-sm">hypopg</code>, we simulate the impact of new indexes on your query execution plans instantly.
            </p>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Zero-cost index verification</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Compare before/after execution plans</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Auto-generate CREATE INDEX SQL</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-32">
          <div className="space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-600">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h3 className="text-2xl font-bold text-slate-900">Database Load by Query</h3>
            </div>
            <p className="text-slate-600 text-lg leading-relaxed">
              See where database time goes, the way Amazon RDS Performance Insights draws it: average active sessions over time, sliced by wait event, SQL, user, host or application, on any PostgreSQL 14+ server.
            </p>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Top SQL with calls/sec, rows/sec and latency per call from pg_stat_statements</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Lock, IO and CPU waits at a glance</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>SQL literals stripped before anything is stored</span>
              </li>
            </ul>
          </div>
          <div className="relative group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-tr from-emerald-500/20 to-teal-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500 opacity-60"></div>
            <img
              src="screenshots/feature-load.png"
              alt="Database load chart sliced by wait event, with Top SQL below"
              className="relative rounded-2xl shadow-2xl border border-slate-200 transform transition-transform duration-500 group-hover:rotate-y-2 group-hover:scale-[1.02]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-32">
          <div className="order-2 lg:order-1 relative group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-bl from-rose-500/20 to-orange-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500 opacity-60"></div>
            <img
              src="screenshots/feature-locks.png"
              alt="Blocking graph with four lock chains and a deadlock"
              className="relative rounded-2xl shadow-2xl border border-slate-200 transform transition-transform duration-500 group-hover:-rotate-y-2 group-hover:scale-[1.02]"
            />
          </div>
          <div className="order-1 lg:order-2 space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-rose-100 flex items-center justify-center text-rose-600">
                <Network className="w-5 h-5" />
              </div>
              <h3 className="text-2xl font-bold text-slate-900">Blocking Graph</h3>
            </div>
            <p className="text-slate-600 text-lg leading-relaxed">
              When queries pile up, see which session blocks which. Root blockers stand out as hubs and waiting sessions as leaves; an idle transaction holding up a migration is obvious at a glance.
            </p>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Deadlock cycles drawn in red</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Query and transaction age for every session; lock mode and wait time for each waiter</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Copyable cancel and terminate SQL, never run for you</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-purple-100 flex items-center justify-center text-purple-600">
                <Cpu className="w-5 h-5" />
              </div>
              <h3 className="text-2xl font-bold text-slate-900">Bring Your Own Model</h3>
            </div>
            <p className="text-slate-600 text-lg leading-relaxed">
              Total privacy or maximum power - the choice is yours. Run 100% locally with Ollama or connect to your preferred LLM provider.
            </p>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Local-first with Ollama</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Support for OpenAI, DeepSeek and Gemini</span>
              </li>
              <li className="flex items-center gap-2 text-slate-600">
                <CheckCircle2 className="w-5 h-5 text-green-500" />
                <span>Switch models on the fly</span>
              </li>
            </ul>
          </div>
          <div className="relative group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-tr from-purple-500/20 to-pink-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500 opacity-60"></div>
            <img
              src="screenshots/feature-byom.png"
              alt="Bring Your Own Model"
              className="relative rounded-2xl shadow-2xl border border-slate-200 transform transition-transform duration-500 group-hover:rotate-y-2 group-hover:scale-[1.02]"
            />
          </div>
        </div>
      </section>

      {/* Quickstart Guide Section */}
      <section id="quickstart" className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-24">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold text-slate-900 mb-4">Start optimizing.</h2>
          <p className="text-slate-500 text-lg">Choose your preferred way to run OptiSchema.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

          {/* Card 1: Quickstart Demo */}
          <div className="group relative bg-slate-900 rounded-2xl p-1 overflow-hidden shadow-2xl">
            <div className="absolute inset-0 bg-gradient-to-r from-blue-500 to-indigo-500 opacity-20 group-hover:opacity-30 transition-opacity"></div>
            <div className="relative h-full bg-slate-900/90 backdrop-blur rounded-xl p-8 flex flex-col">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-blue-500/20 rounded-lg text-blue-400">
                  <Zap className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white">Quickstart Demo</h3>
              </div>
              <p className="text-slate-400 mb-6 flex-1">
                Spin up a seeded database with a tracked query and a measured before/after. Open http://127.0.0.1:8452 and choose "Open seeded comparison".
              </p>

              <div className="bg-black/50 rounded-lg p-4 font-mono text-sm text-slate-300 border border-white/10 relative group/code">
                <div className="flex gap-2 mb-2">
                  <span className="text-slate-600">#</span>
                  <span>Clone & Run</span>
                </div>
                <div className="space-y-1 [overflow-wrap:anywhere]">
                  <p><span className="text-purple-400">git</span> clone https://github.com/arnab2001/Optischema-Slim</p>
                  <p>cd Optischema-Slim</p>
                  <p>OPTISCHEMA_IMAGE=ghcr.io/arnab2001/optischema-slim:latest <span className="text-blue-400">docker</span> compose -f docker-compose.outcome.yml up -d</p>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Production / Container Image */}
          <div className="group relative bg-white rounded-2xl p-1 overflow-hidden shadow-xl border border-slate-200">
            <div className="absolute inset-0 bg-gradient-to-r from-emerald-500 to-teal-500 opacity-0 group-hover:opacity-5 transition-opacity"></div>
            <div className="relative h-full bg-white rounded-xl p-8 flex flex-col">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-emerald-100 rounded-lg text-emerald-600">
                  <Database className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-slate-900">Connect Your DB</h3>
              </div>
              <p className="text-slate-500 mb-6 flex-1">
                Pull the official lightweight image and connect to your local Postgres instance. Open http://127.0.0.1:8080.
              </p>

              <div className="bg-slate-50 rounded-lg p-4 font-mono text-sm text-slate-600 border border-slate-200 relative group/code">
                <div className="flex gap-2 mb-2">
                  <span className="text-slate-400">#</span>
                  <span>Run the image</span>
                </div>
                <div className="space-y-1 [overflow-wrap:anywhere]">
                  <p><span className="text-blue-600">docker</span> run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data ghcr.io/arnab2001/optischema-slim:latest</p>
                </div>
              </div>
            </div>
          </div>

        </div>
        <p className="mt-10 text-center text-sm text-slate-500">
          Keep it running next to your database with Kubernetes: <a href="https://github.com/arnab2001/Optischema-Slim/blob/main/deploy/kubernetes/README.md" target="_blank" className="hover:text-blue-600 transition-colors">Kubernetes guide</a> · <a href="https://github.com/arnab2001/Optischema-Slim/blob/main/docs/setup.md" target="_blank" className="hover:text-blue-600 transition-colors">Setup guide</a> · <a href="https://github.com/arnab2001/Optischema-Slim/blob/main/docs/connect-database.md" target="_blank" className="hover:text-blue-600 transition-colors">Connect a database</a> · <a href="https://github.com/arnab2001/Optischema-Slim/blob/main/demo/showcase.md" target="_blank" className="hover:text-blue-600 transition-colors">Showcase demo</a> (every feature with live data: <code className="font-mono">make showcase</code>)
        </p>
      </section>

      {/* Terminal Section */}
      <section className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-24">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold text-slate-900 mb-4">The Workflow</h2>
          <p className="text-slate-500">How you start OptiSchema today.</p>
        </div>

        <div className="rounded-xl overflow-hidden shadow-2xl bg-[#1e1e1e] font-mono text-sm relative border border-slate-800 ring-1 ring-white/10">
          <div className="bg-[#252525] px-4 py-4 flex items-center gap-2 border-b border-[#333]">
            <div className="flex gap-2">
              <div className="w-3 h-3 rounded-full bg-[#FF5F56]"></div>
              <div className="w-3 h-3 rounded-full bg-[#FFBD2E]"></div>
              <div className="w-3 h-3 rounded-full bg-[#27C93F]"></div>
            </div>
            <div className="ml-4 text-gray-500 text-xs">sh — 80x24</div>
          </div>

          <div className="p-6 text-gray-300 min-h-[220px]">
            <TypewriterTerminal />
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-1 sm:px-2 lg:px-4 py-6 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-2">

            <OptiSchemaLogo />

            {/* <span className="font-semibold text-slate-700 text-sm">OptiSchema Slim © 2024</span> */}
          </div>
          <div className="flex gap-6 text-sm font-medium text-slate-500">
            <a href="https://github.com/arnab2001/Optischema-Slim" target="_blank" className="hover:text-blue-600 transition-colors">GitHub</a>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">Built for developers</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

// --- Components ---

function ShimmerText({ text }: { text: string }) {
  return (
    <span className="relative inline-block text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-500 to-blue-600 bg-[length:200%_auto] animate-text-shimmer">
      {text}
    </span>
  )
}

function SpotlightCard({ children, className = "" }: { children: React.ReactNode, className?: string }) {
  const divRef = useRef<HTMLDivElement>(null)
  const [isFocused, setIsFocused] = useState(false)
  const [position, setPosition] = useState({ x: 0, y: 0 })

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!divRef.current) return
    const rect = divRef.current.getBoundingClientRect()
    setPosition({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  }

  return (
    <div
      ref={divRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsFocused(true)}
      onMouseLeave={() => setIsFocused(false)}
      className={`relative rounded-2xl border border-slate-200 bg-white p-8 overflow-hidden transition-shadow hover:shadow-lg ${className} `}
    >
      <div
        className="pointer-events-none absolute -inset-px opacity-0 transition duration-300"
        style={{
          opacity: isFocused ? 1 : 0,
          background: `radial-gradient(600px circle at ${position.x}px ${position.y}px, rgba(59, 130, 246, 0.06), transparent 40 %)`,
        }}
      />
      <div className="relative h-full">{children}</div>
    </div>
  )
}

function TypewriterTerminal() {
  const [step, setStep] = useState(0)

  // Robust Async Loop
  useEffect(() => {
    let mounted = true;

    const runAnimation = async () => {
      // Loop forever
      while (mounted) {
        setStep(0);
        await new Promise(r => setTimeout(r, 1000));
        if (mounted) setStep(1);

        await new Promise(r => setTimeout(r, 1500));
        if (mounted) setStep(2);

        await new Promise(r => setTimeout(r, 1500));
        if (mounted) setStep(3);

        await new Promise(r => setTimeout(r, 1500));
        if (mounted) setStep(4);

        // Pause at the end before restarting
        await new Promise(r => setTimeout(r, 5000));
      }
    };

    runAnimation();

    return () => { mounted = false; };
  }, []);

  return (
    <div className="space-y-2 font-mono text-sm">
      <div className="flex items-center gap-2">
        <span className="text-green-400">➜</span>
        <span>docker pull ghcr.io/arnab2001/optischema-slim:latest</span>
      </div>

      <div className={`flex items-center gap-2 transition-opacity duration-300 ${step >= 1 ? 'opacity-100' : 'opacity-0'} `}>
        <span className="text-green-400">➜</span>
        <span>docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data ghcr.io/arnab2001/optischema-slim:latest</span>
      </div>

      <div className={`pt-2 text-gray-500 transition-opacity duration-300 ${step >= 2 ? 'opacity-100' : 'opacity-0'} `}>
        [+] Running 1/1<br />
        ✔ Container optischema     <span className="text-green-500">Started</span><br />
      </div>

      <div className={`pt-2 flex items-center gap-2 transition-opacity duration-300 ${step >= 3 ? 'opacity-100' : 'opacity-0'} `}>
        <span className="text-blue-400">ℹ</span>
        <span>Initializing OptiSchema...</span>
      </div>

      <div className={`text-emerald-400 pt-1 transition-opacity duration-300 ${step >= 4 ? 'opacity-100' : 'opacity-0'} `}>
        ✔ Server running on port 8080
        <br />
        <span className="text-white mt-2 block font-bold">Ready! UI running at http://127.0.0.1:8080</span>
      </div>
    </div>
  )
}

export function OptiSchemaLogo() {
  return (
    <div className="flex items-center gap-3 select-none group">
      <img src="logo.svg" alt="" className="h-7 w-7 rounded-md" />

      <div className="flex items-baseline gap-0.5">
        <span className="text-xl font-bold tracking-tight text-slate-900 font-mono">
          OptiSchema
        </span>
        <span className="text-xl font-extrabold text-slate-400 font-mono">
          ::
        </span>
        <span className="text-xl font-bold text-blue-600 font-mono">
          slim
        </span>
      </div>
    </div>

  )
}

function LiveBenchmarkPill() {
  return (
    <div className="relative group cursor-default">
      {/* 1. The Moving Border Gradient (The "Zing") */}
      <div className="absolute -inset-0.5 bg-gradient-to-r from-emerald-500 via-blue-500 to-emerald-500 rounded-full opacity-30 blur-sm group-hover:opacity-60 transition duration-1000 group-hover:duration-200 animate-gradient-xy"></div>

      {/* 2. The Card Content */}
      <div className="relative flex items-center gap-3 px-4 py-2 bg-white rounded-full leading-none border border-slate-200 shadow-sm">

        {/* Icon with Pulse */}
        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100">
          <Zap className="w-3.5 h-3.5 text-emerald-600 fill-emerald-600 animate-pulse" />
        </div>

        <div className="flex items-center gap-2.5 text-sm">
          <span className="text-slate-500 font-medium">Optimization</span>

          {/* The Data Transformation */}
          <div className="flex items-center gap-2 font-mono">
            <span className="text-slate-400 line-through decoration-red-400/50 decoration-2">
              12.4s
            </span>

            {/* Animated Arrow */}
            <ArrowRight className="w-3 h-3 text-slate-300 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all" />

            {/* The Result */}
            <span className="text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
              50ms
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function DockerPullButton() {
  const [state, setState] = useState<'idle' | 'pulling' | 'extracting' | 'copied'>('idle')
  const [progress, setProgress] = useState(0)

  const handleCopy = () => {
    if (state !== 'idle') return

    navigator.clipboard.writeText("docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data ghcr.io/arnab2001/optischema-slim:latest")

    // Start Animation Sequence
    setState('pulling')
    setProgress(0)

    // Simulate progress
    const interval = setInterval(() => {
      setProgress(p => {
        if (p >= 100) {
          clearInterval(interval)
          return 100
        }
        return p + Math.random() * 10 // Random increments
      })
    }, 100)

    setTimeout(() => {
      clearInterval(interval)
      setProgress(100)
      setState('extracting')
    }, 1500)

    setTimeout(() => {
      setState('copied')
    }, 2500)

    setTimeout(() => {
      setState('idle')
      setProgress(0)
    }, 4500)
  }

  return (
    <button
      onClick={handleCopy}
      className={`group relative inline-flex h-12 items-center justify-center gap-3 overflow-hidden rounded-xl border transition-all duration-300 active:scale-95
        ${state === 'idle' ? 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-slate-900 hover:shadow-md' : ''}
        ${state === 'pulling' || state === 'extracting' ? 'border-blue-200 bg-slate-50 text-blue-600' : ''}
        ${state === 'copied' ? 'border-green-200 bg-green-50 text-green-700' : ''}
        min-w-[240px] px-6
      `}
    >
      <div className="relative flex items-center justify-center gap-3 w-full">
        {state === 'idle' && (
          <>
            <Database className="w-4 h-4 transition-transform group-hover:scale-110 duration-300" />
            <div className="flex flex-col items-start leading-none gap-0.5">
              <span className="font-semibold text-sm">Docker Run</span>
              <span className="font-mono text-[10px] text-slate-400 group-hover:text-blue-600 transition-colors">
                docker run --rm...
              </span>
            </div>
            <Copy className="w-3 h-3 text-slate-300 opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-all duration-300" />
          </>
        )}

        {state === 'pulling' && (
          <div className="w-full flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-[10px] font-mono leading-none">
              <span>Pulling image...</span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="h-1.5 w-full bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all duration-100 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-[9px] font-mono text-slate-400 leading-none truncate">
              latest: pulling from ghcr.io/arnab2001/optischema-slim...
            </div>
          </div>
        )}

        {state === 'extracting' && (
          <div className="flex items-center gap-2">
            <div className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500"></span>
            </div>
            <div className="flex flex-col items-start leading-none gap-0.5">
              <span className="font-mono text-xs font-semibold">Starting container...</span>
              <span className="font-mono text-[10px] opacity-70">UI at http://127.0.0.1:8080</span>
            </div>
          </div>
        )}

        {state === 'copied' && (
          <>
            <Check className="w-4 h-4 text-green-600 animate-in zoom-in duration-300" />
            <span className="font-semibold text-sm">Copied!</span>
          </>
        )}
      </div>
    </button>
  )
}
