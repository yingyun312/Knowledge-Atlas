"""知脉后端的 HTTP 接口。"""
import asyncio
import hashlib
import os
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .expand import ExpandRequest, create_expansion, expansion_query
from .graph import create_initial_graph
from .model import ModelError
from .zhihu import SearchError, hot_list, search

load_dotenv()


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with httpx.AsyncClient() as client:
        app.state.http_client = client
        app.state.search_verified = False
        app.state.hot_verified = False
        app.state.hot_cache = None
        app.state.hot_lock = asyncio.Lock()
        yield


app = FastAPI(title="知脉知识引擎", lifespan=lifespan)


class StartRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=200)
    entry: Literal['card', 'search', 'weak_suggestion', 'new_topic']
    seedCardId: str | None = Field(default=None, max_length=200)
    seedSourceIds: list[str] = Field(default_factory=list, max_length=20)


def error(code: str, message: str, status: int, retryable: bool = False) -> JSONResponse:
    return JSONResponse(status_code=status, content={"ok": False, "error": {"code": code, "message": message, "retryable": retryable}})


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, _exc: RequestValidationError):
    return error("INVALID_INPUT", "请求无效，请检查输入长度、数量及节点引用。", 422)


@app.get("/api/health")
async def health(request: Request):
    return {"ok": True, "data": {"status": "ok", "capabilities": {
        "zhihuSearch": bool(getattr(request.app.state, "search_verified", False)),
        "zhihuHot": bool(getattr(request.app.state, "hot_verified", False)), "webSearch": False,
    }, "timestamp": datetime.now(timezone.utc).isoformat()}}


@app.get("/api/search")
async def search_sources(request: Request, q: str = Query(min_length=1, max_length=200), limit: int = Query(default=10, ge=1, le=10)):
    """开发期来源检查入口。"""
    query = q.strip()
    if not query:
        return error("INVALID_INPUT", "请输入非空搜索关键词。", 422)
    try:
        sources = await retrieve_sources(request, query, os.getenv("ZHIHU_ACCESS_SECRET", "").strip(), limit)
    except SearchError as exc:
        return error(exc.code, exc.message, exc.status, exc.retryable)
    if not sources:
        return error("EMPTY_RESULT", "没有找到可用的知乎来源，请尝试其他关键词。", 404)
    return {"ok": True, "data": {"sources": sources}}


async def retrieve_sources(request: Request, query: str, secret: str, limit: int) -> list[dict]:
    try:
        sources = await search(query, secret, request.app.state.http_client, limit)
    except SearchError:
        request.app.state.search_verified = False
        raise
    request.app.state.search_verified = True
    return sources


@app.get("/api/discover")
async def discover(request: Request, category: str | None = None, limit: int = Query(default=8, ge=1, le=12)):
    if category and category.strip():
        return error("INVALID_INPUT", "当前热榜暂不支持按分类筛选。", 422)
    secret = os.getenv("ZHIHU_ACCESS_SECRET", "").strip()
    secret_tag = hashlib.sha256(secret.encode()).hexdigest()
    async with request.app.state.hot_lock:
        cache = request.app.state.hot_cache
        if cache and secret and cache["secret_tag"] == secret_tag and time.monotonic() - cache["at"] < 60:
            sources, retrieved_at, mode = cache["sources"], cache["retrieved_at"], "cached"
        else:
            try:
                sources = await hot_list(secret, request.app.state.http_client, 12)
            except SearchError as exc:
                request.app.state.hot_verified = False
                return error(exc.code, exc.message, exc.status, exc.retryable)
            request.app.state.hot_verified = True
            if not sources:
                return error("EMPTY_RESULT", "知乎热榜暂无可展示的来源。", 404)
            retrieved_at = datetime.now(timezone.utc).isoformat()
            request.app.state.hot_cache = {"secret_tag": secret_tag, "sources": sources, "retrieved_at": retrieved_at, "at": time.monotonic()}
            mode = "live"
    cards = [{"id": "card_" + source["id"], "topic": source["title"],
              "summary": source.get("snippet", "该热点暂未提供摘要，可打开原文了解。"),
              "category": "知乎热榜", "sourceIds": [source["id"]], "sources": [source]}
             for source in sources[:limit]]
    data = {"mode": mode, "cards": cards, "retrievedAt": retrieved_at}
    if mode == "cached":
        data["notice"] = "展示短时缓存的热榜内容。"
    return {"ok": True, "data": data}


@app.post('/api/explorations/start')
async def start_exploration(request: Request, body: StartRequest):
    topic = body.topic.strip()
    if not topic:
        return error('INVALID_INPUT', '请输入非空的探索主题。', 422)
    secret = os.getenv('ZHIHU_ACCESS_SECRET', '').strip()
    try:
        sources = await retrieve_sources(request, topic, secret, 6)
        if not sources:
            return error('EMPTY_RESULT', '没有找到可用的知乎来源，请尝试其他关键词。', 404)
        graph = await create_initial_graph(topic, sources, secret, request.app.state.http_client)
    except SearchError as exc:
        return error(exc.code, exc.message, exc.status, exc.retryable)
    return {'ok': True, 'data': graph}


@app.post("/api/explorations/expand")
async def expand_exploration(request: Request, body: ExpandRequest):
    secret = os.getenv("ZHIHU_ACCESS_SECRET", "").strip()
    try:
        sources = await retrieve_sources(request, expansion_query(body), secret, 8)
        patch = await create_expansion(body, sources, secret, request.app.state.http_client)
    except (SearchError, ModelError) as exc:
        return error(exc.code, str(exc), exc.status, exc.retryable)
    return {"ok": True, "data": patch}
