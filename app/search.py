"""Web search (Tavily if configured, otherwise DuckDuckGo) + trust tagging."""

import asyncio

import httpx

from . import config
from .trust import classify_domain, get_domain


async def _tavily(query: str, limit: int) -> list[dict]:
    async with httpx.AsyncClient(timeout=20) as http:
        resp = await http.post(
            "https://api.tavily.com/search",
            headers={"Authorization": f"Bearer {config.TAVILY_API_KEY}"},
            json={"query": query, "max_results": limit, "search_depth": "basic"},
        )
        resp.raise_for_status()
        return [
            {"title": r.get("title", ""), "url": r.get("url", ""), "snippet": r.get("content", "")}
            for r in resp.json().get("results", [])
        ]


def _ddg_sync(query: str, limit: int) -> list[dict]:
    try:
        from ddgs import DDGS
    except ImportError:  # older package name
        from duckduckgo_search import DDGS
    with DDGS() as ddgs:
        return [
            {"title": r.get("title", ""), "url": r.get("href", ""), "snippet": r.get("body", "")}
            for r in ddgs.text(query, max_results=limit)
        ]


async def _search_one(query: str, limit: int) -> list[dict]:
    try:
        if config.TAVILY_API_KEY:
            return await _tavily(query, limit)
        return await asyncio.to_thread(_ddg_sync, query, limit)
    except Exception:
        return []  # one failed query should not sink the whole analysis


async def search_web(queries: list[str]) -> list[dict]:
    """Run queries in parallel; dedupe by URL; tag each result with a trust tier."""
    batches = await asyncio.gather(
        *[_search_one(q, config.SEARCH_RESULTS_PER_QUERY) for q in queries]
    )
    seen, results = set(), []
    for batch in batches:
        for r in batch:
            url = r["url"]
            if not url or url in seen:
                continue
            seen.add(url)
            r["domain"] = get_domain(url)
            r["trust_tier"] = classify_domain(url)
            r["snippet"] = (r["snippet"] or "")[:500]
            results.append(r)
    # Most trusted first so they survive the cap below
    order = {"most_trusted": 0, "moderately_trusted": 1, "unrated": 2, "least_trusted": 3}
    results.sort(key=lambda r: order[r["trust_tier"]])
    return results[:20]
