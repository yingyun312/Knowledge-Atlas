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
from fastapi import APIRouter, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .deploy import ApiRateLimit, configured_origins, positive_setting
from .expand import ExpandRequest, create_expansion, expansion_query
from .graph import create_initial_graph
from .model import ModelError
from .recap import RecapRequest, create_recap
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


router = APIRouter()
RATE_LIMITED_ROUTES = {
    ("GET", "/api/discover"),
    ("POST", "/api/explorations/start"),
    ("POST", "/api/explorations/expand"),
    ("POST", "/api/explorations/recap"),
}


class StartRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=200)
    entry: Literal['card', 'search', 'weak_suggestion', 'new_topic']
    seedCardId: str | None = Field(default=None, max_length=200)
    seedSourceIds: list[str] = Field(default_factory=list, max_length=20)


def error(code: str, message: str, status: int, retryable: bool = False) -> JSONResponse:
    return JSONResponse(status_code=status, content={"ok": False, "error": {"code": code, "message": message, "retryable": retryable}})


async def validation_error(_request: Request, _exc: RequestValidationError):
    return error("INVALID_INPUT", "请求无效，请检查输入长度、数量及节点引用。", 422)


@router.get("/api/health")
async def health(request: Request):
    return {"ok": True, "data": {"status": "ok", "capabilities": {
        "zhihuSearch": bool(getattr(request.app.state, "search_verified", False)),
        "zhihuHot": bool(getattr(request.app.state, "hot_verified", False)), "webSearch": False,
    }, "timestamp": datetime.now(timezone.utc).isoformat()}}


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


@router.get("/api/discover")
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
            sources = [source for source in sources if source.get("snippet")]
            if not sources:
                return error("EMPTY_RESULT", "知乎热榜暂无可展示的来源。", 404)
            retrieved_at = datetime.now(timezone.utc).isoformat()
            request.app.state.hot_cache = {"secret_tag": secret_tag, "sources": sources, "retrieved_at": retrieved_at, "at": time.monotonic()}
            mode = "live"
    cards = [{"id": "card_" + source["id"], "topic": source["title"],
              "summary": source["snippet"],
              "category": "知乎热榜", "sourceIds": [source["id"]], "sources": [source]}
             for source in sources[:limit]]
    data = {"mode": mode, "cards": cards, "retrievedAt": retrieved_at}
    if mode == "cached":
        data["notice"] = "展示短时缓存的热榜内容。"
    return {"ok": True, "data": data}


@router.post('/api/explorations/start')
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


@router.post("/api/explorations/expand")
async def expand_exploration(request: Request, body: ExpandRequest):
    secret = os.getenv("ZHIHU_ACCESS_SECRET", "").strip()
    try:
        sources = await retrieve_sources(request, expansion_query(body), secret, 8)
        patch = await create_expansion(body, sources, secret, request.app.state.http_client)
    except (SearchError, ModelError) as exc:
        return error(exc.code, str(exc), exc.status, exc.retryable)
    return {"ok": True, "data": patch}


@router.post("/api/explorations/recap")
async def recap_exploration(request: Request, body: RecapRequest):
    secret = os.getenv("ZHIHU_ACCESS_SECRET", "").strip()
    recap = await create_recap(body, secret, request.app.state.http_client)
    return {"ok": True, "data": recap}


def create_app() -> FastAPI:
    api = FastAPI(title="知脉知识引擎", lifespan=lifespan)
    api.add_exception_handler(RequestValidationError, validation_error)
    api.include_router(router)

    if os.getenv("APP_ENV", "development").strip().lower() == "production":
        limiter = ApiRateLimit(
            requests=positive_setting("API_RATE_LIMIT_REQUESTS", 30),
            window_seconds=positive_setting("API_RATE_LIMIT_WINDOW_SECONDS", 60),
        )

        @api.middleware("http")
        async def limit_public_requests(request: Request, call_next):
            if (request.method, request.url.path) in RATE_LIMITED_ROUTES:
                # The server resolves proxy identity; raw forwarding headers are untrusted here.
                host = request.client.host if request.client else "unknown"
                retry_after = limiter.retry_after(host)
                if retry_after is not None:
                    response = error("RATE_LIMITED", "请求过于频繁，请稍后重试。", 429, True)
                    response.headers["Retry-After"] = str(retry_after)
                    return response
            return await call_next(request)
    else:
        api.add_api_route("/api/search", search_sources, methods=["GET"])

    # Register CORS last to wrap rate-limit responses and handle preflights first.
    origins = configured_origins()
    if origins:
        api.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type"],
            expose_headers=["Retry-After"],
        )
    return api


app = create_app()
