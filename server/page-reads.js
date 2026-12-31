// The Worker reads this API to draw public pages (sitemap, tutor, news and community pages). Those reads count
// against the visitor who asked for the page, in an allowance apart from that visitor's own API calls. Without a
// visitor they would all share one allowance, and one busy crawler would turn public pages into 503 for everyone.
const PAGE = "page:";
export const VISITOR_HEADER = "x-giasu-client-ip";
export const API_LIMIT = 240, PAGE_LIMIT = 1200;

// The Worker always overwrites the header on requests from outside, so nobody can claim a page allowance.
export const visitorIp = (request) => request.headers.get("cf-connecting-ip") || "local";
export const pageRead = (request, path) => new Request(new URL(path, request.url), { headers: { [VISITOR_HEADER]: PAGE + visitorIp(request) } });
export const perMinute = (key) => (String(key).startsWith(PAGE) ? PAGE_LIMIT : API_LIMIT);
