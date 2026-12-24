// The scripts of a page with an A/B test, as text. The two inline ones run while the browser reads
// the HTML, before it paints, so no version ever flashes. Their text is always the same (the test's
// data is in attributes), so a Content Security Policy can allow them by hash.
//
// `scripts.test.ts` runs them against a small DOM and checks the hashes. After a change here, copy
// the new hashes from the failed test. Written for old browsers: no optional chaining, no arrows.

/** Visitors that never take part: search engines, previews and test browsers. They see version A. */
const BOTS = '(^|[^u])bot|crawl|spider|slurp|lighthouse|headless|facebookexternalhit|inspectiontool'
export const AB_BOTS = new RegExp(BOTS, 'i')

/**
 * First child of version A's box. Gives the visitor a version (kept in local storage) and puts it
 * in `window.__pcab`. For another version than A it marks the test (`data-ab-on`, the CSS hides A)
 * and opens a `<noscript>`: the browser then reads version A as text up to the empty `<noscript>`
 * at its end, so nothing in A loads or runs. Any error: version A, not counted.
 */
export const AB_PICK_SCRIPT =
  '(function(s){var r=s.parentNode.parentNode,d=r.dataset,k=d.ab,v=d.abv.split(" "),p=d.abs.split(" "),f=d.abf||"",w=window,o=w.__pcab=w.__pcab||{},n=navigator,c=o[k],i,m,S,x;' +
  'if(!c||v.indexOf(c.v)<0){c={v:v[0]};try{' +
  'm=location.search.match(/[?&]ab=([\\w-]+)(?::|%3A)([a-d])/i);' +
  'if(m&&m[1]==k&&v[i="abcd".indexOf(m[2].toLowerCase())])c={v:v[i],p:1};' +
  `else if(f.indexOf("p")<0&&!n.webdriver&&!/${BOTS}/i.test(n.userAgent)&&!(f.indexOf("d")>=0&&(n.doNotTrack=="1"||n.globalPrivacyControl))&&(f.indexOf("c")<0||localStorage["pcab-ok"]=="1")){` +
  'S=JSON.parse(localStorage.pcab||"{}");' +
  'if(!S[k]||v.indexOf(S[k].v)<0){x=Math.random()*p.reduce(function(a,b){return a+ +b},0);for(i=0;i<v.length-1&&(x-=p[i])>=0;i++);S[k]={v:v[i]};localStorage.pcab=JSON.stringify(S)}' +
  'c={v:S[k].v,n:1}}}catch(e){}o[k]=c}' +
  'if(i=v.indexOf(c.v)){r.setAttribute("data-ab-on",i);try{document.write("<noscript>")}catch(e){}}})(document.currentScript)'

/** Last child of the test. Takes the chosen version out of its `<template>`, and sets the posters of its videos. */
export const AB_FILL_SCRIPT =
  '(function(s){var r=s.parentNode,d=r.dataset,c=(window.__pcab||{})[d.ab],i=c?Math.max(0,d.abv.split(" ").indexOf(c.v)):0,b=r.children[i],t=b.firstElementChild;' +
  'if(i&&t&&t.content)b.replaceChild(t.content,t);' +
  'b.querySelectorAll("[data-ab-poster]").forEach(function(e){e.poster=e.getAttribute("data-ab-poster")})})(document.currentScript)'

/** For `script-src` in a strict Content Security Policy. Constant until the scripts change (a release says so). */
export const AB_TEST_SCRIPT_HASHES: readonly string[] = ['sha256-NyEjRSmgP29Qp3/Ov1GV6Q+XBelRXWbj7HQI64lEwTk=', 'sha256-jRcLcfpW0n5drGq1V4Q4M7ezmUNQBWH2g2E5outfZpY=']

/**
 * The file `{api}/builder/ab/goals.js`, on every page while a running test counts visits to a page
 * or custom goals: the goal may be reached on a page without a test, also after a full page load.
 */
export const AB_GOALS_SCRIPT =
  '(function(){var w=window,u=document.currentScript.src.replace(/\\/goals\\.js.*$/,""),l,q=w.abTestGoals||[];' +
  'function run(g){try{var S=JSON.parse(localStorage.pcab||"{}"),h=0,k,x,b;for(k in S){x=S[k];if(x.s&&!x.c&&x.g==g){x.c=h=1;b=JSON.stringify({t:k,v:x.v,e:"goal",s:x.s});' +
  'navigator.sendBeacon&&navigator.sendBeacon(u,b)||fetch(u,{method:"POST",body:b,keepalive:true})}}if(h)localStorage.pcab=JSON.stringify(S)}catch(e){}}' +
  'function goal(n){run("e:"+n)}' +
  'function at(){var p=location.pathname.replace(/\\/+$/,"")||"/";if(p!=l){l=p;run("p:"+p)}}' +
  '["pushState","replaceState"].forEach(function(m){var h=history[m];history[m]=function(){var r=h.apply(this,arguments);setTimeout(at);return r}});' +
  'addEventListener("popstate",at);w.abTestGoals={push:goal};for(var i=0;i<q.length;i++)goal(q[i]);at()})()'

/**
 * The CSS of a test: its boxes add no box to the layout, so the versions sit in the page as the
 * blocks did before. A parent that spaces its children with margins or lines (`space-y-4`,
 * `divide-y`) needs a real box.
 */
export const AB_CSS =
  '[data-ab],[data-ab-i]{display:contents}' +
  '[class*="space-y-"]>[data-ab],[class*="space-x-"]>[data-ab],[class*="divide-"]>[data-ab]{display:block}' +
  '[data-ab-on]>[data-ab-i="0"]{display:none!important}'
