# AI Fake News Detector – Backend

FastAPI backend. One endpoint handles all four input types from your drop-down.

## Setup

```bash
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env              # then put your ANTHROPIC_API_KEY in it
uvicorn app.main:app --reload --port 8000
```

Docs UI: http://localhost:8000/docs

## Endpoint

`POST /api/analyze` (multipart/form-data)

| Field        | When                      |
|--------------|---------------------------|
| `input_type` | always: `text`, `url`, `pdf`, `image` |
| `text`       | `input_type=text`         |
| `url`        | `input_type=url`          |
| `file`       | `input_type=pdf` or `image` |

### Examples

```bash
curl -F input_type=text -F "text=Scientists confirm the moon is made of cheese" localhost:8000/api/analyze
curl -F input_type=url  -F "url=https://example.com/some-article" localhost:8000/api/analyze
curl -F input_type=pdf  -F "file=@report.pdf" localhost:8000/api/analyze
curl -F input_type=image -F "file=@screenshot.png" localhost:8000/api/analyze
```

### Response (what your frontend needs)

- `truth_score` (0 = fake, 100 = true) and `label` -> drive the **meter**
- `sources.most_trusted / moderately_trusted / least_trusted / unrated` -> the **trust categories**,
  each item has `title`, `url`, `domain`, `snippet`, `stance` (supports / contradicts / neutral)
- `detected_language`, `was_translated`, `original_text_preview`, `english_text_preview` -> the **translator** display
- `verdict`, `reasoning`, `red_flags`, `claims`, `confidence`, `summary`

## How it works

1. **Extract**: text as-is; URL fetched (SSRF-protected) and article text pulled; PDF text via pypdf; image read by Claude vision (any language).
2. **Translate**: language detected; non-English text translated to English.
3. **Claims + queries**: Claude extracts checkable claims and search queries.
4. **Web search**: Tavily (if `TAVILY_API_KEY` set) or DuckDuckGo; every result is classified by domain in `app/trust.py`.
5. **Evaluate**: Claude judges claims against the numbered evidence.
6. **Truth meter**: final score = 65% model judgement + 35% trust-weighted source agreement. With no usable evidence the score is pulled toward 50 and confidence is "low".

## Things to customise

- `app/trust.py`: the trusted / least-trusted domain lists. Add outlets relevant to your audience.
- Weights in `analyzer.compute_score` and `trust.TIER_WEIGHT`.
- Scanned (image-only) PDFs aren't supported; users can upload those pages as images instead.

## Before production

- Add rate limiting and authentication (each request makes paid API calls).
- Restrict `CORS_ORIGINS` to your real frontend domain.
- Results are an aid, not a verdict; keep the disclaimer visible in your UI.
