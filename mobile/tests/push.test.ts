import {test} from "node:test";
import assert from "node:assert/strict";
import {eventId,target} from "../src/push/target";
import {MobileApi,type HubEvent} from "../src/api/client";

const base="https://example.com/api/v1", installation="11111111-1111-4111-8111-111111111111";
const a={uid:1,base,installation}, b={uid:2,base,installation:"22222222-2222-4222-8222-222222222222"};
const alert={event_id:"pending:memory:3",installation,link:"https://example.com/not-allowed",mid:888};
const item:HubEvent={id:alert.event_id,mid:7,kind:"memory",action:"review",ref:3,text:"",read:false,name:"",created_at:""};

test("A notification from one signed-in account cannot route another, even with a matching event",()=>{
  assert.equal(eventId(alert,a,1,base),item.id);
  assert.equal(eventId(alert,b,2,base),null);
  assert.equal(eventId(alert,a,2,base),null);
  assert.equal(eventId(alert,a,1,base+"-other"),null);
  assert.equal(eventId(alert,null,1,base),null);
  assert.equal(eventId({event_id:[]},a,1,base),null);
  assert.equal(eventId({...alert,installation:b.installation},a,1,base),null);
});

test("A tap only opens a target from the current authorized inbox",()=>{
  assert.equal(target(item),"/m/7?tab=review&ref=3");
  assert.equal(target(undefined),"/notifications");
  assert.equal(target({...item,action:"none"}),"/notifications");
  for(const kind of ["access","family","transfer","kin"] as const){
    assert.equal(target({...item,kind}),"/notifications?tab=inbox&ref=3&kind="+kind);
  }
  assert.equal(target({...item,kind:"access",action:"requests"}),"/notifications?tab=outbox");
  assert.equal(target({...item,kind:"voice",action:"voice"}),"/m/7?tab=voice&ref=3");
  assert.equal(target({...item,kind:"sign",action:"signs"}),"/m/7?tab=signs&ref=3");
  assert.equal(target({...item,action:"open"}),"/m/7?tab=memories&ref=3");
});

test("Device enrollment and removal use the current account and avoid bearer tokens in URLs", async()=>{
  const requests:{path:string;method?:string;token:string|null}[]=[];
  const api=new MobileApi(base,{get:async()=>"a",set:async()=>{},clear:async()=>{}},async(input,init)=>{
    requests.push({path:String(input),method:init?.method,token:new Headers(init?.headers).get("Authorization")});
    return Response.json({ok:true});
  });
  await api.hydrate();
  await api.enablePush({token:"a".repeat(64),platform:"ios",environment:"development",installation});
  await api.disablePush(installation);
  await api.logout();
  assert.deepEqual(requests,[{path:base+"/hub/devices",method:"PUT",token:"Bearer a"},{path:base+"/hub/devices/"+installation,method:"DELETE",token:"Bearer a"}]);
});
