# Travel Agent Atlas

A travel-planning agent that works on a world map. Ask for "beach destinations in Europe under $3000" and it looks up each candidate, flies you around its picks, and prices the trip.

![Atlas on a laptop, showing its three picks on the map](docs/atlas.png)

## Try it

```bash
npm install
npm run dev:frontend
```

Open http://localhost:3000. No keys needed: it starts in **sample mode**.

| | Sample mode (default) | Live mode |
|---|---|---|
| Who replies | A script with fixed rules | The model you pick |
| Searches | Atlas's own 37 destination records | The web, through [Exa](https://exa.ai) |
| Fares | Made up from distance | The model's estimate from its search |
| Cost | Nothing. Shows what a real run would cost | What the providers report |
| Runs in | The browser | The server, which holds the keys |

The agent loop, tool router, answer checks and cost meter are the same code in both modes. Only the model and the search behind them are swapped.

## How it works

```
message ─▶ ReAct loop ─▶ model ─▶ tool calls ─▶ router ─▶ searches (in parallel)
               ▲                                              │
               └────────────── results go back ◀──────────────┘
               └─▶ checked JSON answer + steps + cost
```

- **[`shared/agent.ts`](shared/agent.ts)** runs the loop. A model can ask for several tools in one turn, and they run at the same time. One request makes at most 4 model calls.
- **[`shared/tools.ts`](shared/tools.ts)** holds the five tools and the router. `research_trip` searches things to do, hotels and flights together. A bad tool call comes back to the model as an error it can fix.
- **[`shared/parse.ts`](shared/parse.ts)** checks everything a model writes. Places that aren't in the data never reach the map.
- **[`shared/cost.ts`](shared/cost.ts)** prices every model call and search. Each reply shows its cost, and the cost log compares the same tokens across all four models.
- **[`api/llm/client.ts`](api/llm/client.ts)** is the one OpenAI-compatible client that reaches all four models.

### Models

| Model | Provider | Input / output per 1M tokens |
|---|---|---|
| Gemini 2.5 Pro | Google | $1.25 / $10.00 |
| DeepSeek V4 Flash | GMI Cloud | $0.14 / $0.28 |
| DeepSeek R1 Distill Llama 70B | GMI Cloud | $0.25 / $0.75 |
| Qwen3.8 Flash | GMI Cloud | $0.16 / $0.47 |

List prices from the providers' pages on 2026-12-31, without discounts. To change a model, edit [`shared/models.ts`](shared/models.ts).

The first version used DeepSeek-R1, Llama 3.3 70B and Qwen 2.5 72B. GMI Cloud no longer lists those.

## Live mode

```bash
cp .env.example .env    # add the keys you have
npm run dev             # page on :3000, server on :8080
```

Then press **Live models** in the chat. `GEMINI_API_KEY` or `GMI_CLOUD_API_KEY` is enough to start, and `EXA_API_KEY` adds web search. The server reads the keys, and the page never sees them.

Live mode has been tested against stand-ins for the providers, not with real keys.

If you put a server with keys on the public internet, anyone who opens it can spend on them. It allows 10 questions a minute per visitor, counted per server instance, and has no login. Set spending limits with the providers first.

| Method | Path | |
|---|---|---|
| `GET` | `/api/health` | Which models and searches this server has keys for |
| `POST` | `/api/chat` | `{ message, model, params?, history?, viewingId? }` → `{ answer, steps, sources, cost }` |

## Tests

```bash
npm test            # agent, router, parser, costs, sample mode and server
npm run test:e2e    # real browser: laptop, Android and iPhone sizes
npm run lint        # types
```

Every pull request runs all of them, builds the Docker image and checks that no key name ends up in the page.

## Hosting

- **GitHub Pages** (sample mode): in Settings > Pages, choose **GitHub Actions** as the source. Each push to `main` then publishes the demo.
- **Vercel** (both modes): import the repository. `vercel.json` sets up the API.
- **Docker** (both modes): `docker compose up --build`, then open http://localhost:8080.

## Limits

- Atlas knows 37 destinations. It won't suggest anywhere else.
- Flight times, daily budgets and seasons in the destination data are rough guides.
- Nothing can be booked here.

## Who made it

Started at a hackathon on March 7, 2026 by [Shram Kadia](https://github.com/Shram007), [Megh Dedhia](https://github.com/m11dedhia) and [Sanjay Kumar Balaji](https://github.com/sanjayb7). The first backend is kept in [`.legacy_backend`](.legacy_backend).

Country borders: [Natural Earth](https://www.naturalearthdata.com/) through [world-atlas](https://github.com/topojson/world-atlas) (ISC license).
