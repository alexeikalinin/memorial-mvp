import { test } from "node:test";
import assert from "node:assert/strict";
import { chatAccess } from "../src/auth/chatAccess";
test("family search and speech respect owner and plan separately",()=>{
  const user={id:1,email:"qa@example.com",username:"qa"};
  for(const [subscription_plan,family,audio] of [["free",false,false],["plus",true,true],["pro",true,true],["lifetime",false,true],["lifetime_pro",false,true]] as const) {
    assert.deepEqual(chatAccess({...user,subscription_plan},1),{owner:true,family,audio});
    assert.deepEqual(chatAccess({...user,subscription_plan},2),{owner:false,family:false,audio:false});
  }
  assert.equal(chatAccess({...user,is_demo:true},2).family,false);
  assert.equal(chatAccess({...user,is_admin:true},2).audio,true);
});
