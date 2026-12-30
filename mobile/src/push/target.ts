import type { HubEvent } from "../api/client";

export type Binding = { uid:number; base:string; installation:string };
export function eventId(data:unknown, binding:Binding|null, uid:number, base:string):string|null {
  if (!binding || binding.uid!==uid || binding.base!==base || !/^[A-Za-z0-9_-]{32,128}$/.test(binding.installation)) return null;
  if (!data || typeof data!=="object") return null;
  const record=data as Record<string,unknown>;
  return record.installation===binding.installation && typeof record.event_id==="string" &&
    record.event_id.length>0 && record.event_id.length<=120 ? record.event_id : null;
}

// Resolve every target from the signed-in account's current feed. Never navigate
// to a URL, page or action supplied by the remote notification itself.
export function target(item?:HubEvent){
  if(!item || item.action==="none") return "/notifications";
  if(item.action==="requests")return "/notifications?tab=outbox";
  if(item.action==="review"&&item.kind!=="memory"){
    if(!item.ref || !["access","kin","family","transfer"].includes(item.kind))return "/notifications";
    return `/notifications?tab=inbox&ref=${item.ref}&kind=${item.kind}` as const;
  }
  if(!item.mid || !Number.isSafeInteger(item.mid) || item.mid<1)return "/notifications";
  const tab=item.action==="open"&&item.kind==="memory"?"memories":item.action;
  return `/m/${item.mid}?tab=${tab}&ref=${item.ref||""}` as const;
}
