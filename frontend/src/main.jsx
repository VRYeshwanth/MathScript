import React,{useState,useEffect,useRef} from 'react';import{createRoot}from'react-dom/client';import './style.css';
const SYMBOL_NAMES = {
  "0": "Zero",
  "1": "One",
  "2": "Two",
  "3": "Three",
  "4": "Four",
  "5": "Five",
  "6": "Six",
  "7": "Seven",
  "8": "Eight",
  "9": "Nine",
  "+": "Addition",
  "−": "Subtraction",
  "×": "Multiplication",
  "÷": "Division",
  "=": "Equal to",
  "≠": "Not equal to",
  "≈": "Approximately equal to",
  "<": "Less than",
  ">": "Greater than",
  "≤": "Less than or equal to",
  "≥": "Greater than or equal to",
  "α": "Alpha",
  "β": "Beta",
  "γ": "Gamma",
  "δ": "Delta",
  "θ": "Theta",
  "λ": "Lambda",
  "μ": "Mu",
  "π": "Pi",
  "σ": "Sigma",
  "ω": "Omega",
  "∫": "Integral",
  "∂": "Partial derivative",
  "∇": "Nabla",
  "∑": "Summation",
  "∏": "Product",
  "√": "Square root",
  "∞": "Infinity",
  "±": "Plus or minus",
  "∈": "Element of"
};
const API=import.meta.env.VITE_API_URL || '/api';
async function req(path,options={}){let r=await fetch(API+path,options);if(!r.ok){let e=Error((await r.json().catch(()=>({}))).detail||r.statusText);e.status=r.status;throw e;}return r;}
function App(){const [admin,setAdmin]=useState(false);return <><header><b>MathScript <small> / DATA LAB</small></b><nav><button onClick={()=>setAdmin(false)}>Contribute</button><button onClick={()=>setAdmin(true)}>Admin</button></nav></header>{admin?<Admin/>:<Collect/>}</>}
function Collect(){let [writer,W]=useState(localStorage.getItem('writer')||''),[task,T]=useState(null),[error,E]=useState(''),[busy,B]=useState(false),[consent,C]=useState(false);let canvas=useRef(),down=useRef(false),method=useRef('unknown');function clear(){let c=canvas.current;if(!c)return;let x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.strokeStyle='#111';x.lineWidth=5;x.lineCap='round';x.lineJoin='round';}async function next(w=writer){try{T(await(await req('/task/'+w)).json());clear();E('')}catch(e){if(e.status===404){localStorage.removeItem('writer');W('');T(null);C(false)}E(e.message)}}useEffect(()=>{if(writer)next(writer)},[writer]);useEffect(clear,[task]);async function start(){try{let d=await(await req('/writers',{method:'POST',body:new URLSearchParams({consent:'true'})})).json();localStorage.setItem('writer',d.writer);W(d.writer)}catch(e){E(e.message)}}function point(e){let c=canvas.current,r=c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]}async function submit(){B(true);try{let blob=await new Promise(r=>canvas.current.toBlob(r,'image/png'));let f=new FormData();f.append('image',blob,'drawing.png');f.append('writer',writer);f.append('task_id',task.task);f.append('method',method.current);await req('/submit',{method:'POST',body:f});await next()}catch(e){E(e.message)}finally{B(false)}}return <main><p className="eyebrow">OPEN HANDWRITING DATASET</p><h1>Make your mark.</h1><p>Help train a model to understand handwritten mathematics.</p>{!writer?<section><h2>Before you contribute</h2><p>Your drawings and pseudonymous writer ID may be published in a research dataset. Do not include names or personal information. Participation is voluntary. Save your writer ID if you need to request removal before publication. Contact the project maintainer using the contact information below. Copies already publicly downloaded cannot be recalled.</p><p>{import.meta.env.VITE_CONTACT || "Ask the project maintainer for removal using your writer ID."}</p><label><input type="checkbox" checked={consent} onChange={e=>C(e.target.checked)}/> I consent to collection and public dataset release.</label><br/><button className="primary" disabled={!consent} onClick={start}>Start drawing</button></section>:<section>{task?<><div className="top"><span>{task.count} samples contributed</span><span>Draw one symbol</span></div><div className="symbol"><span>{task.symbol}</span><span style={{fontSize:"clamp(16px, 4vw, 24px)", fontWeight:500, marginLeft:16, verticalAlign:"middle", display:"inline-block", maxWidth:"100%"}}>{SYMBOL_NAMES[task.symbol]}</span></div><canvas ref={canvas} width="480" height="280" onPointerDown={e=>{if(busy)return;down.current=true;method.current=e.pointerType;let c=canvas.current,x=c.getContext('2d');c.setPointerCapture(e.pointerId);let [a,b]=point(e);x.beginPath();x.moveTo(a,b);x.lineTo(a+.1,b+.1);x.stroke()}} onPointerMove={e=>{if(down.current){let x=canvas.current.getContext('2d');x.lineTo(...point(e));x.stroke()}}} onPointerUp={()=>down.current=false} onPointerCancel={()=>down.current=false}/><div className="actions"><button disabled={busy} onClick={clear}>Clear</button><button disabled={busy} onClick={()=>next()}>Skip</button><button className="primary" disabled={busy} onClick={submit}>{busy?'Saving…':'Submit & next'}</button></div></>:<button onClick={()=>next()}>Load symbol</button>}<small>Writer ID: {writer}</small></section>}{error&&<p role="alert" className="error">{error}</p>}</main>}
function Admin(){let [key,K]=useState(''),[rows,R]=useState([]),[stats,S]=useState([]),[status,U]=useState('pending'),[offset,O]=useState(0),[error,E]=useState('');let headers={'X-Admin-Key':key};async function load(s=status,o=offset){try{let [a,b]=await Promise.all([req(`/admin/samples?status=${s}&offset=${o}`,{headers}),req('/admin/stats',{headers})]);R(await a.json());S(await b.json());E('')}catch(e){E(e.message)}}async function review(id,s){try{await req(`/admin/review/${id}?status=${s}`,{method:'POST',headers});await load()}catch(e){E(e.message)}}async function removeWriter(){let id=window.prompt("Enter the full writer ID to delete");if(!id||!window.confirm("Permanently delete this writer and all their drawings?"))return;try{await req(`/admin/writer/${encodeURIComponent(id)}`,{method:"DELETE",headers});await load()}catch(e){E(e.message)}}async function download(){try{let b=await(await req('/admin/export',{headers})).blob(),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='mathscript-dataset.zip';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch(e){E(e.message)}}return <main><h1>Dataset review</h1><section><input type="password" placeholder="Admin key" value={key} onChange={e=>K(e.target.value)}/><button onClick={()=>load()}>Load dashboard</button><button onClick={download}>Export approved ZIP</button><button onClick={removeWriter}>Delete writer data</button>{error&&<p className="error">{error}</p>}</section><div className="stats">{stats.map(s=><div key={s.label}><b>{s.symbol}</b><small>{s.approved} approved · {s.pending} pending</small></div>)}</div><div className="actions"><select value={status} onChange={e=>{U(e.target.value);O(0);load(e.target.value,0)}}>{['pending','approved','rejected'].map(s=><option key={s}>{s}</option>)}</select><button disabled={!offset} onClick={()=>{O(offset-100);load(status,offset-100)}}>Previous</button><button disabled={rows.length<100} onClick={()=>{O(offset+100);load(status,offset+100)}}>Next</button></div><div className="reviews">{rows.map(r=><article key={r.id}><Preview id={r.id} secret={key}/><b>Expected: {r.symbol}</b><small>{r.method} · {r.writer.slice(0,8)}</small><button onClick={()=>review(r.id,'approved')}>Approve</button><button onClick={()=>review(r.id,'rejected')}>Reject</button></article>)}</div></main>}
function Preview({id,secret}){let [url,U]=useState('');useEffect(()=>{let active=true,u;req('/admin/image/'+id,{headers:{'X-Admin-Key':secret}}).then(r=>r.blob()).then(b=>{if(active){u=URL.createObjectURL(b);U(u)}}).catch(()=>{});return()=>{active=false;if(u)URL.revokeObjectURL(u)}},[id,secret]);return url?<img src={url} alt="Submitted drawing"/>:<p>Image unavailable</p>}
createRoot(document.getElementById('root')).render(<App/>);
