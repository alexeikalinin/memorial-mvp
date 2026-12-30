import {test} from "node:test";
import assert from "node:assert/strict";
import {changedPrivacy,visibilityOf,withVisibility} from "../src/utils/visibility";
import {message} from "../src/utils/errors";
import {MobileApi,ApiError} from "../src/api/client";

const privatePage = {is_public:false,listed:false,allow_access:true,allow_family:false,allow_memories:false,town:"Казань"};
test("privacy excludes private listings and keeps permission to ask by link independent",()=>{
  assert.equal(visibilityOf({...privatePage,listed:true}),"private");
  const searchable=withVisibility(privatePage,"public");
  assert.deepEqual(searchable,{...privatePage,listed:true,is_public:true});
  assert.deepEqual(withVisibility(searchable,"link"),{...privatePage,is_public:true});
  assert.deepEqual(withVisibility(searchable,"private"),privatePage);
  assert.equal(withVisibility({...searchable,allow_access:false},"private").allow_access,false);
});
test("changing chat settings does not undo a concurrent privacy decision",()=>{
  const latest={...privatePage,allow_access:false};
  assert.deepEqual(changedPrivacy(privatePage,{...privatePage,allow_chat:false},latest),{...latest,allow_chat:false});
  assert.throws(()=>changedPrivacy(privatePage,withVisibility(privatePage,"public"),withVisibility(privatePage,"link")),/другом устройстве/);
});
test("public-only search sends the scope and request language",async()=>{
  const api=new MobileApi("https://api.example/api/v1",{get:async()=>null,set:async()=>{},clear:async()=>{}},async (input,init)=>{
    assert.equal(new URL(String(input)).searchParams.get("public_only"),"true");
    assert.equal(new Headers(init?.headers).get("X-Lang"),"ru");
    return new Response("[]");
  });
  assert.deepEqual(await api.kinSearch("Соколова",{public_only:true}),[]);
});
test("recoverable failures are explained without raw Keychain or plan errors",()=>{
  assert.match(message(new Error("Calling setValueWithKeyAsync failed: A required entitlement is not present")),/хранилище/);
  assert.match(message(new ApiError("Your plan allows a maximum of 10 memorial(s)",402)),/лимит мемориалов.*10/);
  assert.equal(message(new Error("Проверьте дату")),"Проверьте дату");
});
