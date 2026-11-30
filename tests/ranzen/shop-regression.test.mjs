import test from "node:test";
import assert from "node:assert/strict";
import { addShopCartItem, readShopCart, updateShopCartItemQuantity, removeShopCartItem, getShopCartSubtotal, getShopCartCount } from "../../app/shop/_lib/shopCart.ts";
import { freshDraft, getRanzenWorkspace, writeRanzenCart } from "../../lib/ranzen/cart.ts";
test("Bestehender Schulbedarf-Warenkorb bleibt vollständig getrennt",()=>{
  const values=new Map(),events=[];
  globalThis.window={localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},dispatchEvent:e=>events.push(e.type)};
  try {
    addShopCartItem({productId:"TEST-school",name:"TEST Heft",price:2.5,quantity:2});
    addShopCartItem({productId:"TEST-school",name:"TEST Heft",price:2.5,quantity:1});
    assert.equal(getShopCartCount(readShopCart()),3);assert.equal(getShopCartSubtotal(readShopCart()),7.5);
    const workspace=getRanzenWorkspace(window.localStorage),draft=freshDraft();
    writeRanzenCart(window.localStorage,workspace,draft,true);
    updateShopCartItemQuantity("TEST-school",4);assert.equal(getShopCartSubtotal(readShopCart()),10);
    assert.equal(JSON.parse(values.get("handzettel_ranzen_cart_v1:"+workspace)).draft.id,draft.id);
    removeShopCartItem("TEST-school");assert.equal(readShopCart().length,0);assert.ok(events.includes("shop-cart-updated"));
  }finally{delete globalThis.window;}
});