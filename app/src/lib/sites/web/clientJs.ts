/**
 * The little the site's pages do in the browser, as plain scripts (the pages
 * are HTML from a route handler, with no React in the browser). What the old
 * React site did with state is done here:
 *
 * - head: the orange switch's colours before the first paint, and on the
 *   English front page the old first-visit rule (a Norwegian browser, or a
 *   remembered NO, goes to /no unless the address says ?lang=…);
 * - site.js: the orange switch, remembering EN / NO, and drawings fading in
 *   (drawn on first from their line file) once a quarter on screen;
 * - owner.js (the owner's pages only): Edit, Publish and the source links,
 *   and in the layout editor's preview, selecting blocks.
 *
 * The line file is read with DOMParser and only its viewBox, path data and
 * stroke widths are kept: nothing from the file runs or styles anything.
 */

const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')

export const HEAD_ORANGE = 'try{if(localStorage.getItem("cc-orange")==="1")document.documentElement.setAttribute("data-orange","")}catch(e){}'

/** The English front page only: where a Norwegian visitor goes. */
export const headLangRedirect = (noHome: string) =>
  `(function(){try{if(new URLSearchParams(location.search).get("lang"))return;var s=null;try{s=localStorage.getItem("cc-lang")}catch(e){}` +
  `var no=s==="no";if(!s){var l=navigator.languages||[navigator.language];for(var i=0;i<l.length;i++){var b=String(l[i]).toLowerCase().split("-")[0];` +
  `if(b==="nb"||b==="nn"||b==="no"){no=true;break}if(b==="en")break}}if(no)location.replace(${safeJson(noHome)}+location.hash)}catch(e){}})();`

export const SITE_JS = `(function(){
"use strict";
var d=document,root=d.documentElement;
function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function set(k,v){try{localStorage.setItem(k,v)}catch(e){}}

// The orange switch, as on the old page.
var box=d.querySelector(".toggle input");
if(box){
  box.checked=root.hasAttribute("data-orange");
  box.addEventListener("change",function(){
    if(box.checked)root.setAttribute("data-orange","");else root.removeAttribute("data-orange");
    set("cc-orange",box.checked?"1":"0");
  });
}

// EN / NO: a choice is remembered; an address that names the language (/no, ?lang=en) is a choice too.
var explicit=root.getAttribute("data-lang-explicit");
if(explicit)set("cc-lang",explicit);
[].forEach.call(d.querySelectorAll("[data-lang-choice]"),function(a){
  a.addEventListener("click",function(){set("cc-lang",a.getAttribute("data-lang-choice"))});
});

// Drawings: fade in once a quarter on screen; a mono drawing with a line file is drawn on first.
var still=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
var NS="http://www.w3.org/2000/svg";
function done(el){el.classList.remove("is-wait");el.classList.remove("is-draw");el.classList.add("is-done")}
function lines(text){
  var doc=new DOMParser().parseFromString(text,"image/svg+xml"),svg=doc.documentElement;
  if(!svg||svg.nodeName!=="svg")return null;
  var vb=svg.getAttribute("viewBox")||"";
  if(!/^[\\d.\\s,-]+$/.test(vb))return null;
  var paths=[].map.call(doc.querySelectorAll("path"),function(p){
    var w=p.getAttribute("stroke-width")||"";
    return {d:p.getAttribute("d")||"",w:/^[\\d.]+$/.test(w)?w:null};
  }).filter(function(p){return /^[MmLlHhVvCcSsQqTtAaZz\\d\\s.,eE+-]+$/.test(p.d)});
  return paths.length?{viewBox:vb,paths:paths}:null;
}
function draw(el,l){
  var svg=d.createElementNS(NS,"svg");
  svg.setAttribute("class","art-fill art-line");
  svg.setAttribute("viewBox",l.viewBox);
  svg.setAttribute("aria-hidden","true");
  var n=l.paths.length;
  // The whole drawing takes about two seconds however many strokes it has.
  var step=n>1?Math.min(0.25,1.4/n):0,dur=Math.max(0.35,Math.min(0.9,2-step*n));
  l.paths.forEach(function(p,i){
    var e=d.createElementNS(NS,"path");
    e.setAttribute("d",p.d);
    e.setAttribute("pathLength","1");
    e.setAttribute("stroke-width",p.w||"4");
    e.style.animationDelay=(i*step)+"s";
    e.style.animationDuration=dur+"s";
    svg.appendChild(e);
  });
  // Done when the last stroke ends; a timer too, as a browser may skip animations it is not painting.
  var finished=false;
  function finish(){if(finished)return;finished=true;svg.remove();done(el)}
  svg.lastChild.addEventListener("animationend",finish);
  setTimeout(finish,((n-1)*step+dur)*1000+500);
  el.appendChild(svg);
  el.classList.remove("is-wait");
  el.classList.add("is-draw");
}
function show(el){
  var line=el.getAttribute("data-line");
  if(!line||still){done(el);return}
  fetch(line).then(function(r){return r.ok?r.text():null}).then(function(t){
    var l=t&&lines(t);
    if(l)draw(el,l);else done(el);
  }).catch(function(){done(el)});
}
var arts=[].slice.call(d.querySelectorAll(".art.is-wait"));
if(!("IntersectionObserver" in window)){arts.forEach(show)}
else{
  var io=new IntersectionObserver(function(entries){
    entries.forEach(function(e){if(e.isIntersecting){io.unobserve(e.target);show(e.target)}});
  },{threshold:0.25});
  arts.forEach(function(el){io.observe(el)});
}
})();
`

export const OWNER_JS = `(function(){
"use strict";
var d=document,bar=d.querySelector(".own-bar");
if(!bar)return;
var site=bar.getAttribute("data-own-site"),doc=bar.getAttribute("data-own-doc"),msg=bar.querySelector(".own-msg");
var api="/api/sites/"+encodeURIComponent(site);
function say(t){if(msg)msg.textContent=t}
function errorOf(r,j){return (j&&(j.message||j.error))||("The server said "+r.status)}
function call(method,url,body){
  return fetch(url,{method:method,headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,credentials:"same-origin"})
    .then(function(r){return r.json().catch(function(){return null}).then(function(j){return {r:r,j:j}})});
}
function toDraft(){var u=new URL(location.href);u.searchParams.set("draft","1");location.href=u.toString()}

// Publish: the doc's saved text becomes the site's next rev.
var pub=bar.querySelector("[data-own-publish]");
if(pub)pub.addEventListener("click",function(){
  pub.disabled=true;say("Publishing…");
  call("POST",api+"/publish",{doc:doc}).then(function(x){
    if(!x.r.ok){pub.disabled=false;say(errorOf(x.r,x.j));return}
    say("Published rev "+x.j.rev);
    var u=new URL(location.href);u.searchParams.delete("draft");location.href=u.toString();
  },function(){pub.disabled=false;say("Could not reach janki")});
});

// Scatterbrain opens a work at its last-opened item, so say which one first.
[].forEach.call(d.querySelectorAll("a[data-own-item]"),function(a){
  a.addEventListener("click",function(e){
    e.preventDefault();
    var go=function(){location.href=a.href};
    call("POST","/api/scatterbrain/works/"+encodeURIComponent(a.getAttribute("data-own-work"))+"/opened",{itemId:a.getAttribute("data-own-item")}).then(go,go);
  });
});

// A slot's drawing in Sketch: the one it has, or a new one at its aspect.
[].forEach.call(d.querySelectorAll("a[data-own-draw]"),function(a){
  a.addEventListener("click",function(e){
    e.preventDefault();
    call("POST","/api/sketch/slots/"+encodeURIComponent(a.getAttribute("data-own-draw"))+"/draw").then(function(x){
      if(x.r.ok&&x.j&&x.j.drawingId)location.href="/sketch/"+encodeURIComponent(x.j.drawingId);else say(errorOf(x.r,x.j));
    },function(){say("Could not reach janki")});
  });
});

// Edit: the section's Markdown, in place, saved back into the doc.
[].forEach.call(d.querySelectorAll("[data-own-section]"),function(btn){
  btn.addEventListener("click",function(){
    var row=btn.parentNode;
    if(row.nextSibling&&row.nextSibling.className==="own-panel"){row.nextSibling.querySelector("textarea").focus();return}
    var key=btn.getAttribute("data-own-section");
    btn.disabled=true;
    call("GET",api+"/web/section?key="+encodeURIComponent(key)).then(function(x){
      btn.disabled=false;
      if(!x.r.ok){say(errorOf(x.r,x.j));return}
      open(row,key,x.j);
    },function(){btn.disabled=false;say("Could not reach janki")});
  });
});
function el(tag,cls,text){var e=d.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e}
function open(row,key,s){
  var panel=el("div","own-panel");
  var area=el("textarea");
  area.value=s.text;area.spellcheck=true;area.setAttribute("aria-label","Markdown of "+key);
  area.rows=Math.min(30,Math.max(6,s.text.split("\\n").length+2));
  var note=el("p","own-panel-note",s.exists?("Saved into “"+s.docTitle+"”. The page shows it as a draft until you publish."):("The doc has no such section yet: this is the built-in text. Saving adds it to “"+s.docTitle+"”."));
  var err=el("p","own-panel-error");
  var buttons=el("div","own-panel-row");
  var save=el("button",null,"Save"),cancel=el("button",null,"Cancel");
  save.type=cancel.type="button";
  buttons.appendChild(save);buttons.appendChild(cancel);
  panel.appendChild(note);panel.appendChild(area);panel.appendChild(buttons);panel.appendChild(err);
  row.parentNode.insertBefore(panel,row.nextSibling);
  area.focus();
  cancel.addEventListener("click",function(){panel.remove()});
  save.addEventListener("click",function(){
    save.disabled=true;err.textContent="";
    call("PUT",api+"/web/section",{key:key,text:area.value,version:s.version}).then(function(x){
      if(x.r.status===409){save.disabled=true;err.textContent=errorOf(x.r,x.j)+" Your text is still here and has not been saved: copy it, then reload.";return}
      if(!x.r.ok){save.disabled=false;err.textContent=errorOf(x.r,x.j);return}
      toDraft();
    },function(){save.disabled=false;err.textContent="Could not reach janki; nothing was saved."});
  });
}

// The layout editor's preview (?blocks=1, framed by janki's own /site-editor):
// a click on a block selects it there instead of following a link, and the
// editor can select one here. Messages go only to and from janki's own origin.
var blocks=[].slice.call(d.querySelectorAll("[data-own-block]"));
if(blocks.length&&window.parent!==window){
  var origin=location.origin;
  var mark=function(id,scroll){blocks.forEach(function(b){
    var on=b.getAttribute("data-own-block")===id;
    b.classList.toggle("own-selected",on);
    if(on&&scroll)b.scrollIntoView({block:"start",behavior:"smooth"});
  })};
  d.addEventListener("click",function(e){
    var t=e.target;
    if(!t||!t.closest||t.closest(".own-panel,.own-edit-row"))return;
    var b=t.closest("[data-own-block]");
    if(!b)return;
    e.preventDefault();
    var id=b.getAttribute("data-own-block");
    mark(id,false);
    window.parent.postMessage({type:"janki-site-block",id:id},origin);
  },true);
  window.addEventListener("message",function(e){
    if(e.origin!==origin||e.source!==window.parent||!e.data||e.data.type!=="janki-site-select")return;
    mark(String(e.data.id),true);
  });
  window.parent.postMessage({type:"janki-site-ready"},origin);
}
})();
`
