# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Request Rate Limiting | `server.ts` | 103–130, 275–608 | Server API, proxy, external fetch, and page fallback routes had no per-IP request limits. | Medium | Fixed | Added bounded in-memory per-IP rate limiters (`20/min` external fetch, `120/min` API/SPA, `180/min` proxy) with automatic cleanup and `Retry-After` responses. |
| Outbound URL & Proxy Controls | `server.ts` | 91–150, 495–555 | The streaming proxy allowed wildcard cross-origin access, did not block embedded URL credentials or internal service ports, passed unvalidated `Range` headers, and forwarded HTML/SVG responses. | High | Fixed | Removed wildcard CORS, blocked URLs with embedded credentials or internal service ports, restricted forwarded `Range` headers to `bytes=<start>-<end>`, capped URL lengths, and rejected `text/html`, `application/xhtml+xml`, and `image/svg+xml` payloads with HTTP `415`. |
| Response Security Headers | `server.ts` | 265–271 | Global baseline browser hardening headers were not consistently attached to all responses. | Low | Fixed | Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` middleware. |
| Dynamic Pattern & URI Decoding | `src/utils/m3uParser.ts` | 152–179 | Attribute parsing constructed a runtime regular expression and `decodeURIComponent` lacked error handling for malformed percent-encoding. | Medium | Fixed | Replaced dynamic regex creation with a static lookup map and wrapped `decodeURIComponent` in a safe fallback. |
| URL Scheme Checks & Playlist Reconstruction | `src/components/ChannelLogo.tsx`, `src/utils/storage.ts`, `src/App.tsx` | 63, 165, 464 | Saved radio entries from browser storage and reconstructed M3U metadata did not strictly validate `http`/`https` schemes or strip line breaks and quotes. | Medium | Fixed | Enforced `http://` / `https://` checks in `ChannelLogo` and `loadScannedRadio`, and stripped newlines and double quotes during M3U reconstruction. |
| Workflow Permissions & Token Cleanup | `.github/workflows/build-apk.yml`, `.github/workflows/deploy-pages.yml` | 12, 28, 324 | Top-level workflow permissions granted write access across all steps and checkout left credentials persisted in `.git/config`. | Medium | Fixed | Narrowed top-level permissions to `contents: read`, isolated write scopes strictly to the tag-only `release` and `deploy` jobs, and added `persist-credentials: false` to checkout steps. |
| Embedded Third-Party Tokens in Uploaded M3U | `public/assets/aistudio/dhanytv_cccbcbad.m3u` | 16, 1396 | The uploaded playlist contains two third-party JWT tokens (`userSessionToken` and a Brightcove URL token) that GitHub Secret Scanning flags if pushed to a public repository. | Medium | Needs Follow-Up | Left intact so default channels remain available; consider setting the GitHub repository to **Private** or removing/replacing those two lines if keeping the repository public. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Health | `package.json`, `bun.lock` | `bun audit` checked 342 packages and found 0 vulnerabilities. |
| Private Keys & Passwords | `.gitignore`, `.github/workflows/build-apk.yml`, `scripts/generate-keystore.sh` | Keystore files (`*.jks`, `*.keystore`) are ignored by Git, passwords are never written into Gradle files, and signing reads secrets strictly from environment variables. |
| Safe Rendering | `src/**/*.tsx` | No raw HTML injection (`innerHTML` / `dangerouslySetInnerHTML`) or dynamic code execution (`eval`) exists in the application. |
| Private Network Blocking | `server.ts` | Outbound requests reject loopback, link-local, metadata (`169.254.169.254`), private IPv4/IPv6 ranges, and re-validate every redirect hop. |

## PoC Verification

### Outbound Proxy Abuse (Metadata, Credentials, Port, and HTML Relay)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted Outbound Proxy Access & Content Relay |
| Impact | High |
| Affected File | `server.ts:91-150`, `server.ts:495-555` |
| Test Scenario | Requests sent to `/api/proxy` targeting `http://169.254.169.254/latest/meta-data/`, `http://user:pass@example.com/stream.m3u8`, `http://example.com:22/`, and `https://example.com/` |

#### How It Was Fixed
Outbound validation now blocks embedded credentials, non-streaming/internal ports, and private/metadata addresses on every redirect hop, while rejecting HTML/SVG responses and omitting wildcard CORS headers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `GET /api/proxy` (`server.ts:495`) | Passes rate limiter and URL length check |
| 2 | `assertPublicHttpUrl` inspects protocol, credentials, port, and resolved IP (`server.ts:132-177`) | Blocks metadata IP, embedded credentials, and port `22` with HTTP `502` |
| 3 | For `https://example.com/`, response `Content-Type` matches `text/html` (`server.ts:535`) | Rejected with HTTP `415 Unsupported Media Type` and no wildcard CORS header |

#### Conclusion
**Fix Verified** - All four abuse scenarios were blocked cleanly against the running server while `/api/health` continued serving all 2,557 channels.

### Missing Request Rate Limiting

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing API Rate Limiting |
| Impact | Medium |
| Affected File | `server.ts:103-130`, `server.ts:372` |
| Test Scenario | 22 rapid consecutive `POST /api/playlist-fetch` requests from the same IP |

#### How It Was Fixed
Added a bounded in-memory per-IP rate limiter enforcing 20 requests per minute on external fetch endpoints (`/api/playlist-fetch` and `/api/radio/indonesia`), returning HTTP `429` with a `Retry-After` header once exceeded.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests 1–20 arrive at `POST /api/playlist-fetch` | Processed normally (HTTP `400` on empty payload) |
| 2 | Requests 21–22 hit `fetchLimiter` (`server.ts:122-127`) | Counter exceeds 20 within the 60s window |
| 3 | Response returned immediately without outbound fetch | HTTP `429 Too Many Requests` |

#### Conclusion
**Fix Verified** - Rapid automated requests were throttled cleanly starting at request 21.
