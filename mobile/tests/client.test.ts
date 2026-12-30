import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MobileApi,
  ApiError,
  normalizeBaseUrl,
  type TokenStore,
} from "../src/api/client";

function harness(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  let token: string | null = null;
  const store: TokenStore = {
    get: async () => token,
    set: async (value) => {
      token = value;
    },
    clear: async () => {
      token = null;
    },
  };
  const api = new MobileApi("https://api.example/api/v1", store, ((url, init) =>
    handler(String(url), init || {})) as typeof fetch);
  return { api, token: () => token };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("a completed introduction is saved on the signed-in account without sending any user data", async () => {
  const { api } = harness((url, init) => {
    if (url.endsWith("/auth/login")) return json({ access_token: "mock", user: { id: 1, intro_seen: false } });
    assert.equal(url, "https://api.example/api/v1/auth/me/intro-seen");
    assert.equal(init.method, "POST");
    assert.equal(init.body, undefined);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer mock");
    return json({ intro_seen: true });
  });
  assert.equal((await api.login("test@example.com", "synthetic")).intro_seen, false);
  assert.deepEqual(await api.markIntroSeen(), { intro_seen: true });
});

test("chat preferences are personal, scoped to one memorial and cleared in neutral mode", async () => {
  const updates: unknown[] = [];
  const { api } = harness((url, init) => {
    assert.equal(url, "https://api.example/api/v1/memorials/7/chat-preferences");
    if (init.method === "PUT") updates.push(JSON.parse(String(init.body)));
    return json({ eligible: true, mode: "neutral", relation: "daughter", nickname: null });
  });
  assert.equal((await api.chatPreferences(7)).eligible, true);
  await api.setChatPreferences(7, "informal", " Соня ");
  await api.setChatPreferences(7, "formal");
  await api.setChatPreferences(7, "neutral", "Соня");
  assert.deepEqual(updates, [
    { mode: "informal", nickname: "Соня" },
    { mode: "formal", nickname: null },
    { mode: "neutral", nickname: null },
  ]);
});

test("native login and JSON uploads use the SAME web API contract", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const { api, token } = harness((url, init) => {
    calls.push({ url, init });
    return url.endsWith("/auth/login")
      ? json({
          access_token: "test-jwt",
          user: { id: 1, email: "test@example.com" },
        })
      : json({ id: 42, content: "История" });
  });
  await api.login("test@example.com", "password");
  await api.createMemory(7, { content: "История" });
  assert.equal(token(), "test-jwt");
  assert.equal(calls[0].url, "https://api.example/api/v1/auth/login");
  assert.equal(calls[1].url, "https://api.example/api/v1/memorials/7/memories");
  assert.equal(
    new Headers(calls[1].init.headers).get("Authorization"),
    "Bearer test-jwt",
  );
  assert.deepEqual(JSON.parse(calls[1].init.body as string), {
    content: "История",
  });
});

test("my pages excludes public pages without ACL and preserves shared viewer pages", async () => {
  const { api } = harness((url) =>
    url.endsWith("/memorials/?personal=true")
      ? json([
          { id: 1, name: "Own" },
          { id: 2, name: "Public" },
          { id: 3, name: "Shared" },
        ])
      : json({
          id: Number(url.split("/").at(-1)),
          current_user_role: url.endsWith("/1")
            ? "owner"
            : url.endsWith("/3")
              ? "viewer"
              : null,
        }),
  );
  assert.deepEqual(
    (await api.listMemorials()).map((p) => p.id),
    [1, 3],
  );
});

test("switching endpoint clears credentials before sending requests", async () => {
  let authorization: string | null = null;
  const { api, token } = harness((url, init) => {
    authorization = new Headers(init.headers).get("Authorization");
    return url.endsWith("login")
      ? json({ access_token: "old", user: { id: 1 } })
      : json({ id: 2 });
  });
  await api.login("x@example.com", "password");
  await api.setBaseUrl("https://another.example/api/v1");
  await api.me();
  assert.equal(token(), null);
  assert.equal(authorization, null);
});

test("401 clears saved session, 403 does not log out the user", async () => {
  let status = 403;
  let expired = 0;
  const { api, token } = harness((url) =>
    url.endsWith("login")
      ? json({ access_token: "saved", user: { id: 1 } })
      : json({ detail: "Denied" }, status),
  );
  await api.login("x@example.com", "password");
  api.onUnauthorized = () => {
    expired++;
  };
  await assert.rejects(api.me(), (e: ApiError) => e.status === 403);
  assert.equal(token(), "saved");
  status = 401;
  await assert.rejects(api.me(), (e: ApiError) => e.status === 401);
  assert.equal(token(), null);
  assert.equal(expired, 1);
});

test("multipart retains browser Blob filename, leaves boundary to fetch", async () => {
  let captured: RequestInit = {};
  const { api } = harness((_, init) => {
    captured = init;
    return json({ id: 8 });
  });
  await api.uploadMedia(7, {
    uri: "blob:test",
    name: "семья.wav",
    mimeType: "audio/wav",
    file: new Blob(["audio"], { type: "audio/wav" }),
  });
  assert.ok(captured.body instanceof FormData);
  assert.equal((captured.body.get("file") as File).name, "семья.wav");
  assert.equal(new Headers(captured.headers).get("Content-Type"), null);
});

test("network failure never masquerades as empty data", async () => {
  const { api } = harness(() => {
    throw new Error("offline");
  });
  await assert.rejects(
    api.listMemories(1),
    (e: ApiError) => e.status === 0 && e.message.includes("сервером"),
  );
});

test("remote cleartext, URL credentials and query strings are rejected", () => {
  for (const value of [
    "http://example.com",
    "https://user:password@example.com",
    "https://example.com?token=x",
    "file:///etc/passwd",
  ])
    assert.throws(() => normalizeBaseUrl(value));
  assert.equal(
    normalizeBaseUrl("http://10.0.2.2:8000/"),
    "http://10.0.2.2:8000/api/v1",
  );
});

test("late request after logout cannot return previous account private data", async () => {
  let resolve!: (value: Response) => void;
  const { api } = harness((url) =>
    url.endsWith("login")
      ? json({ access_token: "old", user: { id: 1 } })
      : new Promise((r) => {
          resolve = r;
        }),
  );
  await api.login("x@example.com", "password");
  const request = api.getMemorial(1);
  await api.logout();
  resolve(json({ name: "Private old data" }));
  await assert.rejects(request, (e: ApiError) => e.status === 401);
});

test("contribution invites default to add-only and reuse a valid matching link", async () => {
  const calls: {url: string; init: RequestInit}[] = [];
  const existing = {token: "existing", invite_url: "https://vspomin.ai/app/contribute/existing", permissions: {add_memories: true, chat: false, view_media: false}};
  const {api} = harness((url, init) => {calls.push({url,init});return url.endsWith('/list') ? json([existing]) : json({token: 'new', ...JSON.parse(String(init.body))});});
  assert.equal((await api.invite(7)).token, 'existing');
  assert.equal(calls.length, 1);
  await api.invite(7, true);
  const create = calls.find(call => call.url.endsWith('/create'))!;
  assert.deepEqual(JSON.parse(String(create.init.body)), {expires_days: 30, permissions: {add_memories: true, chat: true, view_media: false}});
});

test('memory edits/deletion and family chat use existing server contracts',async()=>{
 const calls:{url:string;init:RequestInit}[]=[];
 const {api}=harness((url,init)=>{calls.push({url,init});return json({id:12})});
 await api.updateMemory(7,12,{content:'Исправленная история',event_date:null});
 await api.deleteMemory(7,12);
 await api.chat(7,'Кто был в семье?',true,true);
 assert.equal(calls[0].init.method,'PATCH');
 assert.equal(calls[0].url,'https://api.example/api/v1/memorials/7/memories/12');
 assert.equal(JSON.parse(calls[0].init.body as string).event_date,null);
 assert.equal(calls[1].init.method,'DELETE');
 const body=JSON.parse(calls[2].init.body as string);
 assert.equal(body.include_family_memories,true);assert.equal(body.include_audio,true);
});

test("private draft preserves the original and uses a revision on publish", async () => {
  const calls: {url:string;init:RequestInit}[]=[];
  const {api}=harness((url,init)=>{
    calls.push({url,init});
    if(url.endsWith("/auth/login"))return json({access_token:"test-only",user:{id:1}});
    return json({revision:"v1",file_name:"voice.wav"});
  });
  await api.login("qa@example.com","qa");
  const text={title:"",content:"Семья",event_date:""};
  const file={uri:"blob:test",file:new Blob(["voice"]),name:"voice.wav"};
  await api.getDraft(7);
  const draft=await api.saveDraft(7,text,"",false,file);
  await api.saveDraft(7,text,draft.revision,true);
  await api.saveDraft(7,text,draft.revision,false,null);
  await api.transcribe(7,file);
  await api.createMemory(7,{content:text.content,draft_revision:draft.revision});
  assert.ok(calls[1].url.endsWith("/memorials/7/draft"));
  assert.equal(calls[2].init.method,"PUT");
  assert.equal(new Headers(calls[2].init.headers).get("Content-Type"),null);
  const body=(i:number)=>calls[i].init.body as FormData;
  assert.equal(await (body(2).get("audio") as Blob).text(),"voice");
  assert.equal(body(3).get("revision"),"v1");
  assert.equal(body(3).has("audio"),false);
  assert.equal(body(3).has("remove_audio"),false);
  assert.equal(body(4).get("remove_audio"),"true");
  assert.equal(body(5).get("memorial_id"),"7");
  assert.ok(body(5).has("audio_file"));
  assert.equal(JSON.parse(String(calls[6].init.body)).draft_revision,"v1");
  const src=api.storySource(7,22);
  assert.equal(src.uri,"https://api.example/api/v1/memorials/7/memories/22/original");
  assert.equal(src.headers?.Authorization,"Bearer test-only");
  assert.equal(api.storySource(7,"a&b").uri.endsWith("draft/audio?revision=a%26b"),true);
  await api.logout();
  assert.equal(api.storySource(7,22).headers,undefined);
});

test("stale draft is not silently retried", async()=>{
  let count=0;
  const {api}=harness(()=>{count++;return json({detail:"conflict"},409)});
  await assert.rejects(api.saveDraft(1,{content:"one",title:"",event_date:""},"old",false),
    e=>e instanceof ApiError&&e.status===409);
  assert.equal(count,1);
});

test("late secure storage read cannot restore a signed-out account", async () => {
  const api = new MobileApi("https://api.example/api/v1", {
    get:async()=>"old", set:async()=>{}, clear:async()=>{},
  });
  await Promise.all([api.hydrate(),api.logout()]);
  assert.equal(api.hasSession(),false);
});
test("private audio sends authorization only for this API's own media", async () => {
  const {api}=harness(()=>json({access_token:"test",user:{id:1}}));
  await api.login("qa@example.com","test");
  assert.deepEqual(api.replySource("/api/v1/media/2"),api.mediaSource(2));
  assert.deepEqual(api.replySource("https://cdn.example/api/v1/media/2"),{uri:"https://cdn.example/api/v1/media/2"});
});

test("relative details use one generation and authenticated portraits keep tokens out of URLs", async () => {
  const { api } = harness((url, init) => {
    if (url.endsWith("/auth/login")) return json({ access_token: "example-test", user: { id: 1 } });
    assert.equal(url, "https://api.example/api/v1/family/memorials/8/full-tree?branch=true&max_depth=1&cards=true");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer example-test");
    return Response.json({ nodes: [] });
  });
  await api.login("qa@example.com", "test");
  assert.deepEqual(await api.getRelativeProfiles(8), { nodes: [] });
  assert.deepEqual(api.coverPortraitSource(9), {
    uri: "https://api.example/api/v1/media/portrait/9/cover.jpg",
    headers: { Authorization: "Bearer example-test" },
  });
  assert.deepEqual(api.relativePortraitSource(9, 17), {
    uri: "https://api.example/api/v1/media/avatar/17.jpg",
    headers: { Authorization: "Bearer example-test" },
  });
  assert.deepEqual(api.relativePortraitSource(9), {
    uri: "https://api.example/api/v1/media/portrait/9/avatar.jpg",
    headers: { Authorization: "Bearer example-test" },
  });
});

test("owner can set and clear a chat relationship without changing permissions", async () => {
  const member = {user_id: 8, user_email: "family@example.com", role: "viewer"};
  const {api} = harness((url, init) => {
    if (url.endsWith("/auth/login")) return json({access_token: "test-jwt", user: {id: 1}});
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer test-jwt");
    if (url.endsWith("/memorials/7/access")) return json([member]);
    assert.ok(url.endsWith("/memorials/7/access/8/chat-relation"));
    assert.equal(init.method, "PUT");
    const payload = JSON.parse(String(init.body));
    assert.deepEqual(Object.keys(payload), ["relation"]);
    return json({...member, chat_relation: payload.relation});
  });
  await api.login("owner@example.com", "password");
  assert.equal((await api.chatMembers(7))[0].chat_relation, undefined);
  for (const relation of ["daughter", null] as const) {
    const saved = await api.setChatRelation(7, 8, relation);
    assert.equal(saved.chat_relation, relation);
    assert.equal(saved.role, "viewer");
  }
});

test("scene changes patch only the selected scene and reset with null", async () => {
  const bodies: unknown[] = [];
  const { api } = harness((url, init) => {
    assert.equal(url, "https://api.example/api/v1/memorials/7/scene");
    assert.equal(init.method, "PATCH");
    bodies.push(JSON.parse(String(init.body)));
    return json({ id: 7, appearance_settings: { quote: "Память" } });
  });
  assert.equal((await api.setScene(7, "garden")).appearance_settings?.quote, "Память");
  await api.setScene(7, null);
  assert.deepEqual(bodies, [{ scene: "garden" }, { scene: null }]);
});

test("private card branches preserve negative IDs, conversions and edits use positive IDs", async () => {
  const requests: {url: string; method?: string; body: unknown}[] = [];
  const { api } = harness((url, init) => {
    requests.push({url: url.split("/api/v1")[1], method: init.method, body: init.body && JSON.parse(String(init.body))});
    return json({});
  });
  const data = {name: "Тест", relationship_type: "child", is_living: true, consent: true};
  await api.createFamilyCard(-5, data);
  await api.getRelativeProfiles(-5);
  await api.updateFamilyCard(-9, {name: "Тест 2"});
  await api.searchTree(3, "  ёлка & дед  ");
  await api.convertFamilyCard(-5);
  assert.deepEqual(requests.map(call => call.url), [
    "/family/memorials/-5/cards", "/family/memorials/-5/full-tree?branch=true&max_depth=1&cards=true",
    "/family/cards/9", "/family/memorials/3/tree-search?q=" + encodeURIComponent("ёлка & дед"), "/family/cards/5/convert",
  ]);
  assert.deepEqual(requests.map(item => item.method ?? "GET"), ["POST", "GET", "PATCH", "GET", "POST"]);
  assert.deepEqual(requests[0].body, data);
  assert.deepEqual(requests[2].body, {name: "Тест 2"});
});

test("the first setup step selects the uploaded portrait only on the newly created memorial", async () => {
  const { api } = harness((url, init) => {
    assert.equal(url, "https://api.example/api/v1/memorials/23/cover");
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(String(init.body)), {media_id: 48});
    return json({id: 23, cover_photo_id: 48});
  });
  assert.equal((await api.setCover(23, 48)).cover_photo_id, 48);
});

test("add-only sharing does not reuse expired, ambiguous or broader invitations", async () => {
  const {api} = harness((url, init) => {
    const permissions = {add_memories: true, chat: false, view_media: false};
    if (url.endsWith("/list")) return json([
      {token:"unknown", permissions:{add_memories:true}},
      {token:"chat", permissions:{...permissions,chat:true}},
      {token:"media", permissions:{...permissions,view_media:true}},
      {token:"old", permissions, expires_at:"2001-02-03T00:00:00Z"},
    ]);
    assert.ok(url.endsWith("/create"));
    assert.deepEqual(JSON.parse(String(init.body)), {expires_days:30, permissions});
    return json({token:"restricted", permissions});
  });
  assert.equal((await api.invite(4)).token, "restricted");
});

test("owner album shares one request and excludes public demo seeds on legacy servers", async () => {
  let calls = 0;
  const { api } = harness(() => {
    calls++;
    return json(Array.from({ length: 71 }, (_, id) => ({ id, is_demo_seed: id < 43 })));
  });
  const user = { id: 2, is_admin: true, is_service_owner: false };
  const [a, b] = await Promise.all([api.listMemorials(user), api.listMemorials(user)]);
  assert.equal(calls, 1);
  assert.equal(a.length, 28);
  assert.deepEqual(a, b);
  assert.ok(a.every(item => !item.is_demo_seed));
});

test("album respects server roles without requesting details", async () => {
  const { api } = harness(url => {
    assert.ok(url.endsWith("/memorials/?personal=true"));
    return json([{ id: 9, current_user_role: null }, { id: 8, current_user_role: "viewer" }]);
  });
  assert.deepEqual((await api.listMemorials()).map(m => m.id), [8]);
  assert.match(api.coverPortraitSource(8, "one").uri, /cover\.jpg\?v=one$/);
  assert.match(api.relativePortraitSource(8, undefined, "two").uri, /avatar\.jpg\?v=two$/);
});

test("temporary Google start error retries once and exchange never replays", async () => {
  let starts = 0, exchanges = 0;
  const { api } = harness(url => {
    if (url.endsWith("/start") && ++starts === 2) return json({ attempt_id: "ok" });
    if (url.endsWith("/exchange")) exchanges++;
    return json({ detail: "Unavailable" }, 503);
  });
  assert.equal((await api.startGoogle("challenge")).attempt_id, "ok");
  await assert.rejects(api.completeGoogle("ok", "verifier", "code"), ApiError);
  assert.equal(exchanges, 1);
});

test("album cannot finish for a previous account while its body is being read", async () => {
  const { api } = harness(() => {
    const response = json([]);
    response.json = async () => {
      await api.logout();
      return [{ id: 8, current_user_role: "owner" }];
    };
    return response;
  });
  await assert.rejects(api.listMemorials(), (e: unknown) => e instanceof ApiError && e.status === 401);
});

test("portrait reads coalesce and expire, never cross account or photo versions", async () => {
  const { createPortraitCache } = await import("../src/api/portraitCache");
  let time = 0, count = 0;
  const cache = createPortraitCache(() => time);
  const read = async () => String(++count);
  const cover = () => cache.load("first", "cover?v=1", read);
  assert.deepEqual(await Promise.all([cover(), cover()]), ["1","1"]);
  assert.equal(await cover(), "1");
  assert.equal(await cache.load("first", "cover?v=2", read), "2");
  assert.equal(await cache.load("second", "cover?v=1", read), "3");
  assert.equal(await cover(), "4");
  time += 91000;
  assert.equal(await cover(), "5");
  cache.clear();
  assert.equal(await cover(), "6");
  await assert.rejects(cache.load("first","avatar",async () => { throw Error(); }));
  assert.equal(await cache.load("first","avatar",read), "7");
});

test("signs use the memorial endpoint and only pass a visitor ID for guests", async () => {
  const calls: RequestInit[] = [];
  const { api } = harness((url, init) => {
    assert.equal(url, "https://api.example/api/v1/memorials/7/signs");
    calls.push(init);
    return json(init.method === "POST" ? { id: 8 } : { items: [] });
  });
  const sign = { kind: "candle", variant: "lantern", display_name: "", comment: "" } as const;
  assert.deepEqual((await api.activeSigns(7)).items, []);
  await api.leaveSign(7, sign, "visitor-123");
  await api.leaveSign(7, sign);
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(JSON.parse(String(calls[1].body)), sign);
  assert.equal(new Headers(calls[1].headers).get("X-Memorial-Visitor"), "visitor-123");
  assert.equal(new Headers(calls[2].headers).has("X-Memorial-Visitor"), false);
});

test("private sharing, access and removal use authenticated account operations", async () => {
  const calls: {url:string;method:string;body:unknown}[]=[];
  const { api } = harness((url,init)=>{
    calls.push({url:new URL(url).pathname,method:init.method||"GET",body:init.body?JSON.parse(String(init.body)):null});
    return json({});
  });
  const privacy={is_public:false,listed:true,allow_access:true,allow_family:false,allow_memories:false,town:"Минск"};
  await api.privacy(7,privacy);
  await api.sharePage(7);
  await api.center();
  await api.askToRead(7,"Мы учились вместе");
  await api.askToRead(7,"Хочу отредактировать историю","editor");
  await api.reviewFamily(3,"accept");
  await api.deleteMemorial(7);
  await api.deleteAccount("test@example.com","УДАЛИТЬ");
  assert.deepEqual(calls,[
    {url:"/api/v1/kin/7/privacy",method:"PUT",body:{...privacy,listed:false}},
    {url:"/api/v1/kin/7/share",method:"GET",body:null},
    {url:"/api/v1/kin/center",method:"GET",body:null},
    {url:"/api/v1/memorials/7/access/request",method:"POST",body:{requested_role:"viewer",message:"Мы учились вместе"}},
    {url:"/api/v1/memorials/7/access/request",method:"POST",body:{requested_role:"editor",message:"Хочу отредактировать историю"}},
    {url:"/api/v1/family/requests/3/respond",method:"POST",body:{decision:"accept"}},
    {url:"/api/v1/memorials/7",method:"DELETE",body:null},
    {url:"/api/v1/auth/me/delete",method:"POST",body:{email:"test@example.com",confirmation:"УДАЛИТЬ"}},
  ]);
});
