import{A as e,B as t,D as n,E as r,F as i,H as a,I as o,L as s,O as c,P as l,R as u,T as d,U as f,W as p,_ as m,c as h,d as g,o as _,s as v,x as y,y as b,z as x}from"../chunks/Ckhh75VX.js";import"../chunks/CztvzMeJ.js";import{t as S}from"../chunks/B_T1V_Fj.js";import{t as C}from"../chunks/D9CBy2QB.js";import{t as w}from"../chunks/DUTjbZNf.js";function T(e,t,n=10){let r=[];async function i(){let n=r;r=[];try{let r=await fetch(e,{method:`POST`,headers:{"content-type":`application/json`},body:JSON.stringify({...t(),queries:Object.fromEntries(n.map((e,t)=>[t,e.spec]))})}),{answers:i,detail:a}=await r.json();n.forEach((e,t)=>{let n=i?.[t];n&&!n.error?e.resolve(n):e.reject(Error(n?.error||a||`The server answered ${r.status}`))})}catch(e){n.forEach(t=>t.reject(e))}}return e=>new Promise((t,a)=>{r.push({spec:e,resolve:t,reject:a}),r.length===1&&setTimeout(i,n)})}var E={global_hq:`Global HQ: every country`,western_europe:`Western Europe: France, Germany, Spain`,unprovisioned:`Unprovisioned: no country, refused`},D=`<!-- A dashboard written by someone else: a model, another user. It runs in a sandboxed frame with no network;
     every query goes to the Host. It names measures of the server, never SQL. -->
<period-filter max="2026-11-29" presets="30d,90d,365d,ytd,all" default="2026-06-01, 2026-11-29"></period-filter>
<value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
<value-filter dimension="country" type="select" label="Country"></value-filter>

<score-card title="Revenue" measure="revenue" compare="year"></score-card>
<score-card title="Orders" measure="orders" compare="year"></score-card>
<score-card title="Average order" measure="avg_order_value" compare="year"></score-card>
<score-card title="Discount rate" measure="discount_rate" compare="year" good="down"></score-card>

<div class="bic-row">
  <bar-chart title="Revenue by country" measure="revenue" by="country" sort-by="revenue desc" height="300px"></bar-chart>
  <line-chart title="Revenue by week" measure="revenue" time="week" height="300px"></line-chart>
</div>
<div class="bic-row">
  <bar-chart title="Revenue by month and channel" measure="revenue" time="month" breakdown-by="channel" stacked height="300px"></bar-chart>
  <pie-chart title="Orders by category" measure="orders" by="category" height="300px"></pie-chart>
</div>
<data-table title="Detail by category" by="category" measure="revenue, net_revenue, orders, units, avg_order_value" sort-by="revenue desc"></data-table>
`,O=y(`<option> </option>`),k=y(`<div class="toolbar"><label>Viewing as <select></select></label> <span class="note">Row-level security is applied by the server, not in the browser.</span></div> <div class="sandbox"></div>`,1);function A(y,A){t(A,!0);let j=`${S(`/`)}../playground/api/queries`,M=s(`global_hq`),N=T(j,()=>({profile:e(M)})),P=s(null);function F(t){let n=!1;return w(async()=>{let{embedDashboard:e}=await import(`../chunks/CdUD4dey.js`);return{embedDashboard:e}},[],import.meta.url).then(({embedDashboard:r})=>{n||o(P,r(t,{html:D,resolveQuery:N,components:new URL(`bi-components.js`,C).href,state:{variables:{profile:e(M)}},lang:`en`,autoHeight:!0}))}),()=>{n=!0,e(P)?.destroy(),o(P,null)}}i(()=>{e(P)?.setState({variables:{profile:e(M)},filters:{}})});var I=k(),L=r(I),R=d(L),z=c(d(R));g(z,21,()=>Object.entries(E),([e,t])=>e,(t,r)=>{var i=u(()=>a(e(r),2));let o=()=>e(i)[0],s=()=>e(i)[1];var c=O(),d=n(c,!0),f={};l(()=>{m(d,s()),f!==(f=o())&&(c.value=(c.__value=f)??``)}),b(t,c)}),p(z),v(z),p(R),f(2),p(L);var B=c(L,2);h(B,()=>F),_(z,()=>e(M),e=>o(M,e)),b(y,I),x()}export{A as component};