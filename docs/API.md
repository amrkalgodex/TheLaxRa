# Work FinDoFy — HTTP API contract

All endpoints return JSON. Session is an httpOnly, signed cookie (`wf_session`) set by
`/api/auth/login` and `/api/auth/register`.

Errors: `{ "error": "message", "code": "machine_code" }` with a 4xx/5xx status.

Roles: `customer`, `professional`, `admin`. Admin-only routes are prefixed `/api/admin`
and are enforced server-side (never from client state).

## Auth
| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{role:'customer'\|'professional', fullName, email, password, mobile}` | Creates the account, signs in. |
| POST | `/api/auth/login` | `{email, password}` | |
| POST | `/api/auth/logout` | – | |
| GET | `/api/auth/me` | – | `{user, professional}` (`professional` = own profile or null) |
| PATCH | `/api/auth/profile` | `{fullName?, mobile?}` | |
| POST | `/api/auth/password` | `{currentPassword, newPassword}` | |

## Public discovery
| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/categories` | Active categories, with `professionalCount`. |
| GET | `/api/search?q=&state=&district=&city=&locality=&page=&limit=` | Ranked results `{results[], total, page, limit, took, matchedTerms[]}` |
| GET | `/api/search/suggest?q=` | `{suggestions:[{text,type}], popular:[], recent:[]}` |
| GET | `/api/home` | `{trendingCategories[], recent[], recommended[], popularServices[]}` |
| GET | `/api/professionals/:id` | Public profile (`id` = professional document id). Increments views for non-owners. |
| GET | `/api/professionals/:id/contact` | Auth required. Returns `{mobile, whatsapp}` and counts a contact request. |
| GET | `/api/locations` | `{states:[{state, districts:[{district, cities:[]}]}]}` |

## Inquiries
| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/inquiries` | `{professionalId, type:'inquiry'\|'contact_request', name, mobile, message}` |
| GET | `/api/inquiries/sent` | customer's own |
| GET | `/api/inquiries/received` | professional's own |
| PATCH | `/api/inquiries/:id` | `{status:'new'\|'responded'\|'closed'}` (owner professional only) |

## Favorites & history
| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/favorites` | list of saved professionals |
| POST | `/api/favorites` | `{professionalId}` |
| DELETE | `/api/favorites/:professionalId` | |
| GET | `/api/search/history` | recent queries for the signed-in user |
| DELETE | `/api/search/history` | |

## Professional profile & dashboard
| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/pro/me` | own profile + `completeness` |
| PUT | `/api/pro/me` | full profile payload (upsert by account — never a duplicate record) |
| GET | `/api/pro/stats` | `{views, inquiries, contactRequests, searchAppearances, approvalStatus, paymentStatus, plan}` |
| GET | `/api/pro/payments` | own payment history |

## Plans & payments
| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/plans` | active plans |
| POST | `/api/payments` | `{planId, method:'upi'}` → `{payment, upi:{vpa,name,amount,link,qrPayload}}`; amount is taken from the plan server-side |
| POST | `/api/payments/:id/utr` | `{utr}` — stores the reference for admin verification (never auto-approves) |
| GET | `/api/payments/:id` | own payment |

## Notifications
| GET | `/api/notifications` · POST | `/api/notifications/read` `{id?}` (all when omitted) |

## Uploads
| POST | `/api/uploads` | multipart `file`, field name `file`; images only, ≤5 MB → `{url}` |
| POST | `/api/uploads/document` | private verification document → `{id}` (admin + owner only) |

## Admin
| GET | `/api/admin/overview` |
| GET | `/api/admin/professionals?status=pending\|approved\|rejected\|all&q=` |
| PATCH | `/api/admin/professionals/:id` | `{approvalStatus?, isPublished?, isActive?, reason?}` |
| GET | `/api/admin/payments?status=` |
| PATCH | `/api/admin/payments/:id` | `{action:'approve'\|'reject', note?}` |
| GET/POST/PATCH/DELETE | `/api/admin/categories[/:id]` |
| GET/POST/PATCH | `/api/admin/plans[/:id]` |
| GET/PUT | `/api/admin/settings` |
| GET | `/api/admin/users?role=&q=` · DELETE `/api/admin/users/:id` |
| GET | `/api/admin/reports` · PATCH `/api/admin/reports/:id` `{status}` |
| GET | `/api/admin/audit` |

Every admin mutation writes a row to `audit_log`.
