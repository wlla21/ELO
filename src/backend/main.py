import json
import os
from collections import deque
from pathlib import Path
from time import monotonic

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

app = FastAPI(title="ELO AI API")
allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "https://wlla21.github.io,http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

request_times: dict[str, deque[float]] = {}
RATE_LIMIT = 12
RATE_WINDOW_SECONDS = 60


class SentenceRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    selected_symbols: list[str] = Field(default_factory=list, max_length=20)


class SentenceSuggestion(BaseModel):
    sentence: str = Field(min_length=1, max_length=300)


def check_rate_limit(request: Request) -> None:
    forwarded_for = request.headers.get("x-forwarded-for", "")
    client_ip = (
        forwarded_for.split(",")[-1].strip()
        if forwarded_for
        else request.client.host if request.client else "unknown"
    )
    now = monotonic()
    recent_requests = request_times.setdefault(client_ip, deque())

    while recent_requests and now - recent_requests[0] >= RATE_WINDOW_SECONDS:
        recent_requests.popleft()

    if len(recent_requests) >= RATE_LIMIT:
        raise HTTPException(
            status_code=429,
            detail="Please wait before asking for more AI suggestions.",
        )

    recent_requests.append(now)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/sentence", response_model=SentenceSuggestion)
async def suggest_sentence(
    payload: SentenceRequest,
    request: Request,
) -> SentenceSuggestion:
    check_rate_limit(request)

    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="The AI service is not configured.")

    context = {
        "typed_text": payload.text.strip(),
        "selected_symbols": payload.selected_symbols,
    }
    request_body = {
        "model": os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"),
        "temperature": 0.3,
        "max_tokens": 220,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": (
                    "Help an AAC user express themselves using their selected picture "
                    "symbols and any typed context. Return one JSON object with exactly "
                    'one string field: "sentence". Turn symbol labels such as "eat" and '
                    '"apple" into a short, natural sentence such as "I want to eat an '
                    'apple." Preserve the user\'s intent, do not invent personal details, '
                    "and keep the sentence clear and respectful."
                ),
            },
            {"role": "user", "content": json.dumps(context, ensure_ascii=False)},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json=request_body,
            )
            response.raise_for_status()
    except httpx.TimeoutException as error:
        raise HTTPException(
            status_code=504,
            detail="The AI service took too long to respond.",
        ) from error
    except httpx.HTTPStatusError as error:
        if error.response.status_code == 401:
            detail = "The AI service rejected its API key. Check GROQ_API_KEY on Render."
        elif error.response.status_code == 429:
            detail = "The AI service is busy. Please try again shortly."
        else:
            detail = f"The AI provider returned an error ({error.response.status_code})."
        raise HTTPException(status_code=502, detail=detail) from error
    except httpx.RequestError as error:
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the AI service.",
        ) from error

    try:
        content = response.json()["choices"][0]["message"]["content"]
        suggestion = SentenceSuggestion.model_validate_json(content)
    except (IndexError, KeyError, TypeError, ValueError) as error:
        raise HTTPException(
            status_code=502,
            detail="The AI service returned an invalid suggestion.",
        ) from error

    return suggestion