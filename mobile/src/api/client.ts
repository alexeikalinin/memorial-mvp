import {websiteBase} from "../navigation/links";
import type { CenterItem, Privacy, KinSettings, KinProposal, KinResult, KinRequest, KinRole, KinRelation } from "../utils/kin";
import { portraits } from "./portraitCache";
import { appendUpload } from "./upload";
/** Mobile transport only. The existing FastAPI service remains the source of truth. */
export type Role = "owner" | "editor" | "viewer";
export type SharedRole = Exclude<Role, "owner">;
export interface AccessRequest {
  id: number;
  user_id: number;
  user_email: string;
  requested_role: SharedRole;
  message?: string | null;
}
export interface OwnershipTransfer {
  id: number;
  memorial_id: number;
  memorial_name: string | null;
  from_user_id: number;
  to_user_id: number;
  recipient_email: string | null;
  keep_editor: boolean;
  status: "pending" | "accepted" | "rejected" | "cancelled";
}
export const relationLabels = {
  daughter: "Дочь", son: "Сын", mother: "Мать", father: "Отец",
  wife: "Жена", husband: "Муж", sister: "Сестра", brother: "Брат",
  granddaughter: "Внучка", grandson: "Внук",
} as const;
export type ChatRelation = keyof typeof relationLabels | null;
export interface ChatPreferences {
  eligible: boolean;
  mode: "neutral" | "informal" | "formal";
  nickname: string | null;
  relation: string | null;
}
export interface ChatMember {
  user_id: number;
  user_email: string;
  role: Role;
  chat_relation?: ChatRelation;
}
export interface User {
  id: number;
  email: string;
  username: string;
  full_name?: string | null;
  email_verified?: boolean;
  intro_seen?: boolean;
  subscription_plan?: string;
  is_admin?: boolean;
  is_service_owner?: boolean;
  is_demo?: boolean;
}
export interface StoryText { title: string; content: string; event_date: string }
export interface StoryDraft extends StoryText {
  revision: string;
  file_name: string | null;
  transcribed: boolean;
}
export interface Memory {
  has_original?: boolean;
  id: number;
  title?: string | null;
  content: string;
  event_date?: string | null;
  created_at: string;
  contributor_name?: string | null;
  status: string;
}
export interface Media {
  id: number;
  memorial_id: number;
  media_type: string;
  file_name: string;
  file_url?: string | null;
  mime_type?: string | null;
  created_at: string;
}
export interface MemorialAppearance {
  scene?: string | null;
  theme?: "album" | "portrait" | "family";
  family_photo_id?: number | null;
  quote?: string;
  flowers?: string;
  flower_type?: string | null;
  flower_color?: string | null;
  candle?: string;
}
export interface PersonalDetails {
  surname?:string|null;
  given_name?:string|null;
  patronymic?:string|null;
  no_patronymic?:boolean;
  birth_city?:string|null;
  birth_year_only?:number|null;
  death_year_only?:number|null;
}
export interface Preferences { birthday:string|null; greeting_mid:number|null; anniversaries:boolean; signs:boolean; updates:boolean }
export interface HubEvent {
 id:string; kind:"kin"|"memory"|"access"|"family"|"transfer"|"sign"|"birthday"|"anniversary"|"voice"|"material";
 mid:number|null; name:string; text:string; action:"review"|"open"|"signs"|"requests"|"voice"|"none";
 ref:number|null;read:boolean;created_at:string;
}
export interface Voice {id:number;name:string;provider:string;state:string;active:boolean;created_at:string|null}
export interface Memorial extends PersonalDetails {
  allow_signs?:boolean;
  allow_chat?:boolean;
  allow_family_context?:boolean;
  updated_at?: string | null;
  is_demo_seed?: boolean;
  portrait_settings?: { cover?: { crop?: unknown } | null; avatar?: { media_id?: number | null; crop?: unknown } | null } | null;
  appearance_settings?: MemorialAppearance | null;
  tree_layout_json?: { oakRows?: unknown } | null;
  id: number;
  name: string;
  description?: string | null;
  gender?: "male" | "female" | null;
  maiden_name?: string | null;
  birth_date?: string | null;
  death_date?: string | null;
  owner_id?: number;
  cover_photo_id?: number | null;
  cover_photo_url?: string | null;
  is_public: boolean;
  allow_access?: boolean;
  allow_memories?: boolean;
  current_user_role?: Role | null;
  media?: Media[];
  memories?: Memory[];
  memories_count?: number;
  media_count?: number;
}
export interface Relationship {
  id: number;
  related_memorial_id: number;
  related_memorial_name?: string | null;
  relationship_type: string;
  custom_label?: string | null;
}
export interface FamilyCardData {
  name: string;
  gender?: "male" | "female" | null;
  birth_date?: string | null;
  death_date?: string | null;
  is_living: boolean;
  consent: boolean;
}
export interface FamilyEdge {
  source: number;
  target: number;
  type: string;
  label?: string | null;
}
export interface RelativeProfile {
  restricted?: boolean;
  generation?: number;
  neighbor_count?: number;
  maiden_name?: string | null;
  name?: string;
  birth_date?: string | null;
  death_date?: string | null;
  is_card?: boolean;
  can_add_card?: boolean;
  can_convert?: boolean;
  is_living?: boolean;
  has_more?: boolean;
  portrait_settings?: { avatar?: { media_id?: number | null } | null } | null;
  memorial_id: number;
  birth_year?: number | null;
  death_year?: number | null;
  gender?: "male" | "female" | null;
  avatar_photo_id?: number | null;
  cover_photo_id?: number | null;
}
export interface TimelineItem {
  id: number;
  year: number;
  date_label: string;
  type: string;
  title?: string | null;
  content?: string | null;
  media_id?: number | null;
}
export interface ChatResponse {
  answer: string;
  audio_url?: string | null;
  audio_error?: string | null;
  sources: string[];
  suggest_memory?: boolean;
}
export interface UploadFile {
  uri: string;
  name: string;
  mimeType?: string;
  type?: string;
  file?: Blob;
}
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(
      "Укажите полный адрес сервера, например https://example.com/api/v1",
    );
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Некорректный адрес сервера");
  const host = url.hostname;
  const local =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (url.protocol !== "https:" && !local)
    throw new Error("Для удалённого сервера требуется HTTPS");
  url.pathname = url.pathname.replace(/\/+$/, "") || "/api/v1";
  return url.toString().replace(/\/$/, "");
}

export type SignInput = {
  kind: "flowers" | "candle";
  variant: string;
  flower_type?: string;
  flower_color?: string;
  display_name: string;
  comment: string;
};
export type MemorialSign = SignInput & {
  id: number;
  expires_at: string;
  created_at: string;
  already_active?: boolean;
};

export class MobileApi {
  signJournal(id: number, offset = 0) {
    return this.request<{ total: number; items: MemorialSign[] }>(
      `/memorials/${id}/signs/journal?offset=${offset}&limit=100`,
    );
  }
  activeSigns(id: number) {
    return this.request<{ items: MemorialSign[]; candle_lit: boolean }>(`/memorials/${id}/signs`);
  }
  leaveSign(id: number, input: SignInput, visitor?: string) {
    return this.request<MemorialSign>(`/memorials/${id}/signs`, {
      method: "POST", body: JSON.stringify(input),
      headers: visitor ? { "X-Memorial-Visitor": visitor } : {},
    });
  }

  private token: string | null = null;
  private baseUrl: string;
  private revision = 0;
  private guestId = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  onUnauthorized?: () => void;
  constructor(
    baseUrl: string,
    private store: TokenStore,
    private fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
  }
  async hydrate() {
    const revision = this.revision;
    const token = await this.store.get();
    if (revision === this.revision) this.token = token;
  }
  getBaseUrl() {
    return this.baseUrl;
  }
  sessionVersion() {return this.revision}
  hasSession() {
    return !!this.token;
  }
  setGuestId(value: string) {
    if (/^[a-zA-Z0-9-]{16,64}$/.test(value)) this.guestId = value;
  }
  getGuestId() {
    return this.guestId;
  }
  async setBaseUrl(url: string) {
    const next = normalizeBaseUrl(url);
    if (next !== this.baseUrl) {
      await this.logout();
      this.baseUrl = next;
    }
  }
  async logout() {
    portraits.clear();
    this.revision++;
    this.token = null;
    await this.store.clear();
  }
  private async request<T>(
    path: string,
    init: RequestInit = {},
    authenticated = true,
    bytes = false,
  ): Promise<T> {
    const revision = this.revision;
    const token = authenticated ? this.token : null;
    const headers = new Headers(init.headers);
    headers.set("X-Lang", "ru");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData))
      headers.set("Content-Type", "application/json");
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      path.startsWith("/hub/devices/") ? 4000 : path.includes("/avatar/chat") || path === "/auth/me/delete"
        ? 120000
        : path.includes("/upload") || init.body instanceof FormData
          ? 120000
          : 30000,
    );
    try {
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      if (revision !== this.revision)
        throw new ApiError("Сессия изменилась. Откройте страницу заново.", 401);
      if (!response.ok) {
        if (response.status === 401 && token) {
          await this.logout();
          this.onUnauthorized?.();
        }
        let message = response.status === 503
          ? "Сервис временно недоступен. Попробуйте ещё раз через несколько секунд."
          : `Ошибка запроса (${response.status})`;
        try {
          const data = await response.json();
          if (typeof data.detail === "string") message = data.detail;
          else if (Array.isArray(data.detail))
            message = data.detail
              .map((item: { msg?: string }) => item.msg || "")
              .join("\n");
        } catch {
          /* No JSON error body. */
        }
        throw new ApiError(message, response.status);
      }
      if (response.status === 204) return undefined as T;
      const data = (bytes ? new Uint8Array(await response.arrayBuffer()) : await response.json()) as T;
      if (revision !== this.revision)
        throw new ApiError("Сессия изменилась. Откройте страницу заново.", 401);
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.name === "AbortError")
        throw new ApiError(
          "Сервер не ответил вовремя. Проверьте соединение и повторите.",
          0,
        );
      throw new ApiError(
        "Не удалось связаться с сервером. Проверьте интернет и адрес сервера.",
        0,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
  private async acceptSession(token: string, revision: number) {
    if (!token || revision !== this.revision)
      throw new ApiError("Сессия изменилась. Войдите заново.", 401);
    await this.store.set(token);
    if (revision !== this.revision) {
      if (!this.token) await this.store.clear();
      throw new ApiError("Сессия изменилась. Войдите заново.", 401);
    }
    portraits.clear();
    this.revision++;
    this.token = token;
  }
  async login(email: string, password: string) {
    const revision = this.revision;
    const result = await this.request<{ access_token: string; user: User }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) },
      false,
    );
    await this.acceptSession(result.access_token, revision);
    return result.user;
  }
  private async retryUnavailable<T>(operation: () => Promise<T>): Promise<T> {
    const revision = this.revision;
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof ApiError) || ![502, 503, 504].includes(error.status)) throw error;
      await new Promise(resolve => setTimeout(resolve, 650));
      if (revision !== this.revision) throw error;
      return operation();
    }
  }

  yandexStatus() {
    return this.retryUnavailable(() =>
      this.request<{ enabled: boolean }>("/auth/yandex/mobile/status", {}, false),
    );
  }
  async completeYandex(verifier: string, code: string) {
    const revision = this.revision;
    const { access_token } = await this.request<{ access_token: string }>(
      "/auth/yandex/exchange",
      { method: "POST", body: JSON.stringify({ verifier, code }) },
      false,
    );
    if (!access_token) throw new Error("Яндекс не завершил вход. Повторите попытку.");
    // Resolve the account with the new token before replacing any local session.
    const user = await this.request<User>(
      "/auth/me", { headers: { Authorization: `Bearer ${access_token}` } }, false,
    );
    await this.acceptSession(access_token, revision);
    return user;
  }
  startGoogle(challenge: string) {
    return this.retryUnavailable(() => this.beginGoogle(challenge));
  }
  private beginGoogle(challenge: string) {
    return this.request<{
      attempt_id: string;
      authorization_url: string;
      expires_in: number;
    }>(
      "/auth/mobile/google/start",
      { method: "POST", body: JSON.stringify({ challenge }) },
      false,
    );
  }
  async completeGoogle(attempt_id: string, verifier: string, code: string) {
    const revision = this.revision;
    const result = await this.request<{ access_token: string; user: User }>(
      "/auth/mobile/google/exchange",
      { method: "POST", body: JSON.stringify({ attempt_id, verifier, code }) },
      false,
    );
    await this.acceptSession(result.access_token, revision);
    return result.user;
  }
  register(
    username: string,
    email: string,
    password: string,
    fullName?: string,
  ) {
    return this.request<User>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          username,
          email,
          password,
          full_name: fullName || undefined,
        }),
      },
      false,
    );
  }
  me() {
    return this.retryUnavailable(() => this.request<User>("/auth/me"));
  }
  markIntroSeen() {
    return this.request<{ intro_seen: true }>("/auth/me/intro-seen", { method: "POST" });
  }
  private pendingAlbum?: { revision: number; key: string; promise: Promise<Memorial[]> };

  listMemorials(user?: Pick<User, "id" | "is_admin" | "is_service_owner">) {
    const revision = this.revision;
    const elevated = !!(user?.is_admin || user?.is_service_owner);
    const key = String(user?.id) + ":" + elevated;
    const pending = this.pendingAlbum;
    if (pending && pending.revision === revision && pending.key === key) return pending.promise;
    const promise = this.fetchAlbum(elevated).finally(() => {
      if (this.pendingAlbum?.promise === promise) this.pendingAlbum = undefined;
    });
    this.pendingAlbum = { revision, key, promise };
    return promise;
  }

  private async fetchAlbum(elevated: boolean) {
    const revision = this.revision;
    // Legacy list includes all public pages. Keep "My pages" restricted to actual ACL.
    const pages = (await this.retryUnavailable(() => this.request<Memorial[]>("/memorials/?personal=true")))
      .filter(page => !page.is_demo_seed);
    if (pages.every(page => page.current_user_role !== undefined)) {
      return pages.filter(page => !!page.current_user_role);
    }
    // Older servers already grant a site administrator the owner role on all returned pages.
    if (elevated) return pages.map(page => ({ ...page, current_user_role: "owner" as const }));
    const own: Memorial[] = [];
    for (let offset = 0; offset < pages.length; offset += 4) {
      if (revision !== this.revision) throw new ApiError("Сессия изменилась.", 401);
      const batch = await Promise.all(
        pages.slice(offset, offset + 4).map(async (page) => {
          try {
            const detail = await this.getMemorial(page.id);
            return detail.current_user_role
              ? { ...page, current_user_role: detail.current_user_role }
              : null;
          } catch (error) {
            if (error instanceof ApiError && [403, 404].includes(error.status))
              return null;
            throw error;
          }
        }),
      );
      own.push(
        ...batch.filter(
          (page): page is Memorial & { current_user_role: Role } =>
            page !== null,
        ),
      );
    }
    return own;
  }
  getMemorial(id: number) {
    return this.request<Memorial>(`/memorials/${id}`);
  }
  createMemorial(data: PersonalDetails & {
    birth_city?: string;
    name: string;
    description?: string;
    maiden_name?: string | null;
    gender?: "male" | "female" | null;
    birth_date?: string | null;
    death_date?: string | null;
    is_public?: boolean;
  }) {
    return this.request<Memorial>("/memorials/", {
      method: "POST",
      body: JSON.stringify({ ...data, language: "ru" }),
    });
  }
  setCover(id: number, mediaId: number) {
    return this.request<Memorial>(`/memorials/${id}/cover`, {
      method: "PATCH", body: JSON.stringify({ media_id: mediaId }),
    });
  }
  setScene(id: number, scene: string | null) {
    return this.request<Memorial>(`/memorials/${id}/scene`, {
      method: "PATCH",
      body: JSON.stringify({ scene }),
    });
  }
  updateMemorial(
    id: number,
    data: PersonalDetails & Partial<
      Pick<
        Memorial,
        "name" | "description" | "is_public" | "birth_date" | "death_date" | "maiden_name" | "gender"
      >
    >,
  ) {
    return this.request<Memorial>(`/memorials/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }
  deleteMemorial(id:number) {
    return this.request<void>(`/memorials/${id}`, {method:"DELETE"});
  }
  listMemories(id: number) {
    return this.request<Memory[]>(`/memorials/${id}/memories`);
  }
  getDraft(id:number) {
    return this.request<StoryDraft|null>(`/memorials/${id}/draft`);
  }
  saveDraft(id:number, text:StoryText, revision:string, transcribed:boolean, audio?:UploadFile|null) {
    const body = new FormData();
    for (const [k,v] of Object.entries(text)) body.append(k,v);
    body.append("revision",revision);
    body.append("transcribed",String(transcribed));
    if(audio) appendUpload(body,"audio",audio);
    if(audio===null) body.append("remove_audio","true");
    return this.request<StoryDraft>(`/memorials/${id}/draft`,{method:"PUT",body});
  }
  transcribe(id:number, file:UploadFile) {
    const body = new FormData();
    appendUpload(body,"audio_file",file);
    body.append("language","ru");
    body.append("memorial_id",String(id));
    return this.request<{text:string}>("/ai/transcribe",{method:"POST",body});
  }
  storySource(id:number, key:number|string) {
    const path = typeof key==="number" ? `memories/${key}/original` : `draft/audio?revision=${encodeURIComponent(key)}`;
    return {uri:`${this.baseUrl}/memorials/${id}/${path}`,headers:this.token ? {Authorization:`Bearer ${this.token}`} : undefined};
  }
  createMemory(
    id: number,
    data: { title?: string; content: string; event_date?: string; draft_revision?: string },
  ) {
    return this.request<Memory>(`/memorials/${id}/memories`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  updateMemory(id:number, memoryId:number, data:{title?:string;content:string;event_date?:string|null}) {
    return this.request<Memory>(`/memorials/${id}/memories/${memoryId}`,{method:"PATCH",body:JSON.stringify(data)});
  }
  deleteMemory(id:number,memoryId:number) {
    return this.request<void>(`/memorials/${id}/memories/${memoryId}`,{method:"DELETE"});
  }
  submitPublicMemory(
    id: number,
    data: { title?: string; content: string; contributor_name: string },
  ) {
    return this.request<Memory>(`/memorials/${id}/memories/public`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  listMedia(id: number) {
    return this.request<Media[]>(`/memorials/${id}/media`);
  }
  async uploadMedia(id: number, file: UploadFile) {
    const form = new FormData();
    appendUpload(form, "file", file);
    return this.request<Media>(`/memorials/${id}/media/upload`, {
      method: "POST",
      body: form,
    });
  }
  usage() {
    return this.request<{
      plan: string; period: string; chat_messages_used: number;
      chat_messages_limit: number | null; plan_expires_at: string | null;
    }>("/billing/usage");
  }
  joinWaitlist(email: string) {
    return this.request<{already_registered: boolean}>("/waitlist/", {
      method: "POST", body: JSON.stringify({email, source:"mobile-pricing"}),
    });
  }
  deleteAccount(email: string, confirmation: string) {
    return this.request<unknown>("/auth/me/delete", {
      method: "POST", body: JSON.stringify({email, confirmation}),
    });
  }
  guestPage(id:number){return this.request<Memorial>(`/memorials/${id}`,{},false)}
  favorites(){return this.request<{id:number;name:string}[]>("/hub/favorites")}
  favorite(id:number,save:boolean){return this.request<{ok:true}>(`/hub/favorites/${id}`,{method:save?"PUT":"DELETE"})}
  pushStatus(){return this.request<{ios:boolean;android:boolean;ios_development:boolean}>("/hub/push-status")}
  enablePush(body:{installation:string;token:string;platform:"ios"|"android";environment:"development"|"production"}){
    return this.request<{ok:true}>("/hub/devices",{method:"PUT",body:JSON.stringify(body)})
  }
  disablePush(installation:string){
    return this.request<{ok:true}>(`/hub/devices/${encodeURIComponent(installation)}`,{method:"DELETE"})
  }
  notifications(){return this.request<{unread:number;items:HubEvent[]}>("/hub/notifications")}
  markRead(ids:string[]){return this.request<{ok:true}>("/hub/read",{method:"POST",body:JSON.stringify({ids})})}
  preferences(changes?:Preferences){return this.request<Preferences>("/hub/preferences",changes?{method:"PUT",body:JSON.stringify(changes)}:{})}
  voices(id:number){return this.request<{voices:Voice[]}>(`/ai/voice/versions?memorial_id=${id}`)}
  selectVoice(id:number,version:number){return this.request<Voice>(`/ai/voice/versions/${version}/select?memorial_id=${id}`,{method:"PATCH"})}
  previewVoice(id:number,version:number){
    return this.request<Uint8Array>(`/ai/voice/preview?memorial_id=${id}&version_id=${version}&model=s2-pro&language=ru`,{method:"POST"},true,true);
  }
  cleanVoice(id:number,file:UploadFile){
    const body=new FormData();appendUpload(body,"audio_file",file);
    return this.request<Uint8Array>(`/ai/voice/prepare?memorial_id=${id}`,{method:"POST",body},true,true);
  }
  uploadVoice(id:number,files:UploadFile[],name:string){
    const body=new FormData();
    for(const file of files)appendUpload(body,"audio_files",file);
    if(name.trim())body.append("voice_name",name.trim());
    return this.request<unknown>(`/ai/voice/upload?memorial_id=${id}`,{method:"POST",body});
  }
  privacy(id: number, changes?: Privacy) {
    return this.request<Privacy>(`/kin/${id}/privacy`, changes ?
      {method: "PUT", body: JSON.stringify({...changes, listed:!!changes.is_public && changes.listed})} : {});
  }
  pageOptions(id:number) {
    return this.request<Pick<Privacy,"allow_access"|"allow_memories"|"allow_family"|"allow_signs"|"allow_chat">>(`/kin/${id}/options`);
  }
  askToRead(id:number, note:string, role:"viewer"|"editor"="viewer") {
    return this.request<AccessRequest>(`/memorials/${id}/access/request`, {
      method:"POST",body:JSON.stringify({requested_role:role,message:note}),
    });
  }
  sharePage(id: number) {
    return this.request<{link: string; qr: string}>(`/kin/${id}/share`);
  }
  center() {
    return this.request<CenterItem[]>("/kin/center");
  }
  reviewFamily(id: number, decision: "accept" | "reject" | "cancel") {
    return this.request<unknown>(`/family/requests/${id}`+(decision==="cancel" ? "" : "/respond"),
      decision==="cancel" ? {method:"DELETE"} : {method:"POST", body:JSON.stringify({decision})});
  }
  kinSearch(q: string, filters: {
    birth_year?: string; death_year?: string; town?: string;
    birth_approx?: boolean; death_approx?: boolean; public_only?: boolean;
  } = {}) {
    const query = new URLSearchParams({q: q.trim()});
    for (const key of ["birth", "death"] as const) {
      const year = filters[`${key}_year`]?.trim();
      if (year) {
        query.set(`${key}_year`, year);
        if (filters[`${key}_approx`]) query.set(`${key}_approx`, "true");
      }
    }
    if (filters.public_only) query.set("public_only", "true");
    if (filters.town?.trim()) query.set("town", filters.town.trim());
    return this.request<KinResult[]>("/kin/search?" + query.toString());
  }
  kinMatches(person: {name: string; birth_date: string; death_date: string; birth_city: string}) {
    return this.request<KinResult[]>("/kin/matches", {method:"POST", body:JSON.stringify(person)});
  }
  kinMemory(id: number, content: string) {
    return this.request<unknown>(`/kin/${id}/memory`, {method:"POST", body:JSON.stringify({ content: content.trim() })});
  }
  kinResolve(code: string) {
    return this.request<KinResult[]>("/kin/resolve", {method:"POST", body:JSON.stringify({code})});
  }
  kinSettings(id:number, changes?: Pick<KinSettings,"mode"|"town"> & {rotate?:boolean}) {
    return this.request<KinSettings>(`/kin/${id}/settings`, changes ?
      {method:"PUT",body:JSON.stringify(changes)} : {});
  }
  kinRequests() { return this.request<KinRequest[]>("/kin/requests"); }
  kinPropose(proposal:KinProposal) {
    return this.request<unknown>("/kin/requests",{method:"POST",body:JSON.stringify(proposal)});
  }
  kinRespond(id:number,link:boolean,role:KinRole,block=false) {
    return this.request<unknown>(`/kin/requests/${id}/respond`,{method:"POST",body:JSON.stringify({link,role,block})});
  }
  kinUnblock(id:number) { return this.request<unknown>(`/kin/requests/${id}/unblock`,{method:"POST"}); }
  kinCancel(id:number) {
    return this.request<unknown>(`/kin/requests/${id}`,{method:"DELETE"});
  }
  kinConnect(id:number,target:number,relation:KinRelation) {
    return this.request<unknown>(`/family/memorials/${id}/relationships`,{method:"POST",body:JSON.stringify({
      related_memorial_id:target,relationship_type:relation,is_public:false,
    })});
  }
  getRelationships(id: number) {
    return this.request<Relationship[]>(
      `/family/memorials/${id}/relationships`,
    );
  }
  getRelativeProfiles(id: number, depth = 1, target?: number) {
    return this.request<{ nodes: RelativeProfile[]; edges?: FamilyEdge[] }>(
      `/family/memorials/${id}/full-tree?branch=true&max_depth=${depth}&cards=true${target == null ? "" : `&target=${target}`}`,
    );
  }
  searchTree(id: number, query: string) {
    return this.request<RelativeProfile[]>(
      `/family/memorials/${id}/tree-search?q=${encodeURIComponent(query.trim())}`,
    );
  }
  createFamilyCard(id: number, data: FamilyCardData & { relationship_type: string }) {
    return this.request<RelativeProfile>(`/family/memorials/${id}/cards`, {
      method: "POST", body: JSON.stringify(data),
    });
  }
  updateFamilyCard(id: number, data: Partial<FamilyCardData>) {
    return this.request<RelativeProfile>(`/family/cards/${Math.abs(id)}`, {
      method: "PATCH", body: JSON.stringify(data),
    });
  }
  convertFamilyCard(id: number) {
    return this.request<{ memorial_id: number }>(`/family/cards/${Math.abs(id)}/convert`, {
      method: "POST",
    });
  }
  coverPortraitSource(id: number, version?: string) {
    return {
      uri: `${this.baseUrl}/media/portrait/${id}/cover.jpg${version ? `?v=${encodeURIComponent(version)}` : ""}`,
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : undefined,
    };
  }
  relativePortraitSource(id: number, automaticPhoto?: number, version?: string) {
    return {
      uri: automaticPhoto ? `${this.baseUrl}/media/avatar/${automaticPhoto}.jpg`
        : `${this.baseUrl}/media/portrait/${id}/avatar.jpg${version ? `?v=${encodeURIComponent(version)}` : ""}`,
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : undefined,
    };
  }
  getTimeline(id: number) {
    return this.request<TimelineItem[]>(`/memorials/${id}/timeline`);
  }
  chatPreferences(id: number) {
    return this.request<ChatPreferences>(`/memorials/${id}/chat-preferences`);
  }
  setChatPreferences(id: number, mode: ChatPreferences["mode"], nickname = "") {
    return this.request<ChatPreferences>(`/memorials/${id}/chat-preferences`, {
      method: "PUT",
      body: JSON.stringify({ mode, nickname: mode === "neutral" ? null : nickname.trim() || null }),
    });
  }
  chatMembers(id: number) {
    return this.request<ChatMember[]>(`/memorials/${id}/access`);
  }
  grantAccess(id: number, email: string, role: SharedRole) {
    return this.request<ChatMember>(`/memorials/${id}/access`, {
      method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase(), role }),
    });
  }
  updateAccess(id: number, userId: number, role: SharedRole) {
    return this.request<ChatMember>(`/memorials/${id}/access/${userId}`, {
      method: "PATCH", body: JSON.stringify({ role }),
    });
  }
  revokeAccess(id: number, userId: number) {
    return this.request<void>(`/memorials/${id}/access/${userId}`, { method: "DELETE" });
  }
  accessRequests(id: number) {
    return this.request<AccessRequest[]>(`/memorials/${id}/access/requests`);
  }
  reviewAccess(id: number, requestId: number, decision: "approve" | "reject") {
    return this.request<ChatMember | void>(`/memorials/${id}/access/requests/${requestId}/${decision}`, { method: "POST" });
  }
  ownershipTransfers() {
    return this.request<OwnershipTransfer[]>("/memorials/ownership/transfers");
  }
  transferOwnership(id: number, email: string, keepEditor: boolean) {
    return this.request<OwnershipTransfer>(`/memorials/${id}/ownership/transfer`, {
      method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase(), keep_editor: keepEditor }),
    });
  }
  respondToTransfer(transferId: number, decision: "accept" | "reject" | "cancel") {
    return this.request<OwnershipTransfer>(`/memorials/ownership/transfers/${transferId}/respond`, {
      method: "POST", body: JSON.stringify({ decision }),
    });
  }
  setChatRelation(id: number, userId: number, relation: ChatRelation) {
    return this.request<ChatMember>(`/memorials/${id}/access/${userId}/chat-relation`, {
      method: "PUT", body: JSON.stringify({ relation }),
    });
  }
  getPendingMemories(id: number) {
    return this.request<Memory[]>(`/memorials/${id}/memories/pending`);
  }
  approveMemory(id: number, memoryId: number) {
    return this.request<Memory>(
      `/memorials/${id}/memories/${memoryId}/approve`,
      { method: "POST" },
    );
  }
  rejectMemory(id: number, memoryId: number) {
    return this.request<void>(`/memorials/${id}/memories/${memoryId}/reject`, {
      method: "POST",
    });
  }
  savedAnswers(id: number) {
    return this.request<SavedAnswer[]>(`/featured-answers/memorials/${id}/saved`);
  }
  guestAnswers(id: number) {
    return this.request<GuestAnswer[]>(`/featured-answers/memorials/${id}/guest`);
  }
  revoiceAnswer(id: number, row: SavedAnswer) {
    return this.request<ChatResponse & {audio_preview_id?: string; answer_cache_id?: number}>(`/ai/avatar/chat`, {method: "POST", body: JSON.stringify({...(row.audio_variants.find(v => v.key === row.audio_variant)?.generation_settings || row.generation_settings), memorial_id: id, question: row.question, include_audio: true, regenerate_audio: true, include_family_memories: false})});
  }
  chooseAudio(cacheId: number, previewId: string, accept: boolean) {
    return this.request(`/ai/avatar/audio-preview/${cacheId}/${previewId}`, {method: "POST", body: JSON.stringify({accept})});
  }
  selectAnswer(cacheId: number, publish: boolean, audioVariant: string | null, position: number) {
    return this.request(`/featured-answers/saved/${cacheId}`, {method: "PUT", body: JSON.stringify({publish_to_guests: publish, audio_variant: audioVariant, position})});
  }
  revokeInvite(token: string) {
    return this.request<void>(`/invites/${encodeURIComponent(token)}`, {method: "DELETE"});
  }
  async invite(id: number, chat = false) {
    type Invite = {invite_url: string; token: string; expires_at?: string | null; permissions: {add_memories?: boolean; chat?: boolean; view_media?: boolean}};
    const current = await this.request<Invite[]>(`/invites/memorials/${id}/list`);
    const existing = current.find(item =>
      (!item.expires_at || new Date(item.expires_at) > new Date()) &&
      item.permissions?.add_memories === true &&
      item.permissions.chat === chat && item.permissions.view_media === false
    );
    return existing || this.request<Invite>(`/invites/memorials/${id}/create`, {method: "POST", body: JSON.stringify({expires_days: 30, permissions: {add_memories: true, chat, view_media: false}})});
  }
  chat(id: number, question: string, includeAudio = false, includeFamily = false) {
    return this.request<ChatResponse>(
      `/ai/avatar/chat?guest_id=${this.guestId}`,
      {
        method: "POST",
        body: JSON.stringify({
          memorial_id: id,
          question,
          include_audio: includeAudio,
          include_family_memories: includeFamily,
          use_persona: true,
          language: "ru",
        }),
      },
    );
  }
  mediaUrl(id: number) {
    return `${this.baseUrl}/media/${id}`;
  }
  mediaSource(id: number) {
    return {
      uri: this.mediaUrl(id),
      headers: this.token
        ? { Authorization: `Bearer ${this.token}` }
        : undefined,
    };
  }
  publicPageUrl(id: number) {
    return this.websiteUrl(`/m/${id}`);
  }
  websiteUrl(path = "") {
    return websiteBase() + path;
  }
  replySource(url: string) {
    const uri = this.resolveMediaUrl(url);
    const match = /\/media\/(\d+)$/.exec(uri);
    if (match && uri === this.mediaUrl(Number(match[1])))
      return this.mediaSource(Number(match[1]));
    return { uri };
  }
  resolveMediaUrl(url: string) {
    return new URL(url, this.baseUrl + "/").toString();
  }
}

export interface GuestAnswer { id: number; question: string; answer: string; audio_url: string | null }
export interface SavedAnswer { generation_settings: Record<string, unknown>; cache_id: number; question: string; answer: string; sources: string[]; source_memory_ids: number[]; audio_variants: {key: string; audio_url: string; generation_settings?: Record<string, unknown>}[]; featured: boolean; stale: boolean; audio_variant: string | null; position: number | null }
