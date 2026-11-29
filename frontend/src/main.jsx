import React, { useState, useEffect, useRef } from 'react'; import { createRoot } from 'react-dom/client'; import './style.css';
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
const API = import.meta.env.VITE_API_URL || '/api';
async function req(path, options = {}) {
	let r = await fetch(API + path, options);
	if (!r.ok) {
		let e = Error((await r.json().catch(() => ({}))).detail || r.statusText);
		e.status = r.status;
		throw e;
	}
	return r;
}
function App() {
	const [admin, setAdmin] = useState(false);
	return <>
		<header>
			<b>MathScript <small> / DATA LAB</small></b>
			<nav>
				<button onClick={() => setAdmin(false)}>Contribute</button>
				<button onClick={() => setAdmin(true)}>Admin</button>
			</nav>
		</header>
		{admin ? <Admin /> : <Collect />}
	</>
}
function Collect() {
	let [writer, W] = useState(localStorage.getItem('writer') || ''), [task, T] = useState(null), [error, E] = useState(''), [busy, B] = useState(false), [consent, C] = useState(false);
	let canvas = useRef(), down = useRef(false), method = useRef('unknown');
	function clear() {
		let c = canvas.current;
		if (!c) return;
		let x = c.getContext('2d');
		x.fillStyle = 'white';
		x.fillRect(0, 0, c.width, c.height);
		x.strokeStyle = '#111';
		x.lineWidth = 5;
		x.lineCap = 'round';
		x.lineJoin = 'round';
	}
	async function next(w = writer) {
		try {
			T(await (await req('/task/' + w)).json());
			clear();
			E('')
		} catch (e) {
			if (e.status === 404) {
				localStorage.removeItem('writer');
				W('');
				T(null);
				C(false)
			}
			E(e.message)
		}
	}
	useEffect(() => {
		if (writer) next(writer)
	}, [writer]);
	useEffect(clear, [task]);
	async function start() {
		try {
			let d = await (await req('/writers', { method: 'POST', body: new URLSearchParams({ consent: 'true' }) })).json();
			localStorage.setItem('writer', d.writer);
			W(d.writer)
		} catch (e) {
			E(e.message)
		}
	}
	function point(e) {
		let c = canvas.current, r = c.getBoundingClientRect();
		return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]
	}
	async function submit() {
		B(true);
		try {
			let blob = await new Promise(r => canvas.current.toBlob(r, 'image/png'));
			let f = new FormData();
			f.append('image', blob, 'drawing.png');
			f.append('writer', writer);
			f.append('task_id', task.task);
			f.append('method', method.current);
			await req('/submit', { method: 'POST', body: f });
			await next()
		} catch (e) {
			E(e.message)
		} finally {
			B(false)
		}
	}
	return <main>
		<p className="eyebrow">OPEN HANDWRITING DATASET</p>
		<h1>Make your mark.</h1>
		<p>Help train a model to understand handwritten mathematics.</p>
		{!writer ? <section>
			<h2>Before you contribute</h2>
			<p>Your drawings and pseudonymous writer ID may be published in a research dataset. Do not include names or personal information. Participation is voluntary. Save your writer ID if you need to request removal before publication. Contact the project maintainer using the contact information below. Copies already publicly downloaded cannot be recalled.</p>
			<p>
				{import.meta.env.VITE_CONTACT || "Ask the project maintainer for removal using your writer ID."}
			</p>
			<label><input
				type="checkbox"
				checked={consent}
				onChange={e => C(e.target.checked)}
			/> I consent to collection and public dataset release.</label>
			<br />
			<button
				className="primary"
				disabled={!consent}
				onClick={start}
			>Start drawing</button>
		</section> : <section>
			{task ? <>
				<div className="top">
					<span>{task.count} samples contributed</span>
					<span>Draw one symbol</span>
				</div>
				<div className="symbol">
					<span>
						{task.symbol}
					</span>
					<span style={{ fontSize: "clamp(16px, 4vw, 24px)", fontWeight: 500, marginLeft: 16, verticalAlign: "middle", display: "inline-block", maxWidth: "100%" }}>
						{SYMBOL_NAMES[task.symbol]}
					</span>
				</div>
				<canvas
					ref={canvas}
					width="480"
					height="280"
					onPointerDown={e => {
						if (busy) return;
						down.current = true;
						method.current = e.pointerType;
						let c = canvas.current, x = c.getContext('2d');
						c.setPointerCapture(e.pointerId);
						let [a, b] = point(e);
						x.beginPath();
						x.moveTo(a, b);
						x.lineTo(a + .1, b + .1);
						x.stroke()
					}}
					onPointerMove={e => {
						if (down.current) {
							let x = canvas.current.getContext('2d');
							x.lineTo(...point(e));
							x.stroke()
						}
					}}
					onPointerUp={() => down.current = false}
					onPointerCancel={() => down.current = false}
				/>
				<div className="actions">
					<button disabled={busy} onClick={clear}>Clear</button>
					<button disabled={busy} onClick={() => next()}>Skip</button>
					<button
						className="primary"
						disabled={busy}
						onClick={submit}
					>
						{busy ? 'Saving…' : 'Submit & next'}
					</button>
				</div>
			</> : <button onClick={() => next()}>Load symbol</button>}
			<small>Writer ID: {writer}</small>
		</section>}
		{error && <p role="alert" className="error">
			{error}
		</p>}
	</main>
}
const PAGE_SIZE = 100; // Existing backend limit.
const STATUSES = ['pending', 'approved', 'rejected'];
const emptyTotals = () => ({ pending: 0, approved: 0, rejected: 0 });
function summarizeStats(stats) {
	return stats.reduce((totals, row) => {
		for (const s of STATUSES) totals[s] += Number(row[s] || 0);
		return totals;
	}, emptyTotals());
}

function Admin() {
	const [key, K] = useState('');
	const [secret, setSecret] = useState('');
	const [rows, R] = useState([]);
	const [totals, setTotals] = useState(emptyTotals);
	const [status, U] = useState('pending');
	const [offset, O] = useState(0);
	const [fullPage, setFullPage] = useState(false);
	const [error, E] = useState('');
	const [busy, B] = useState('');
	const [reviewing, setReviewing] = useState('');
	const lock = useRef(false);
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const headers = { 'X-Admin-Key': secret };
	const blocked = Boolean(busy || reviewing);

	async function fetchPage(s, o, auth) {
		const response = await req(`/admin/samples?status=${s}&offset=${o}`, { headers: auth });
		return response.json();
	}

	async function load(s = status, o = offset, credential = secret, login = false) {
		if (lock.current) return;

		lock.current = true;
		B(login ? 'Signing in…' : 'Loading…');
		E('');
		try {
			const auth = { 'X-Admin-Key': credential };
			let [data, counts] = await Promise.all([
				fetchPage(s, o, auth),
				req('/admin/stats', { headers: auth }).then(r => r.json())
			]);

			// A changing queue can leave the requested offset beyond its end.
			if (!data.length && o > 0) {
				o = 0;
				data = await fetchPage(s, o, auth);
			}
			if (!mounted.current) return;

			R(data);
			setTotals(summarizeStats(counts));
			U(s);
			O(o);
			setFullPage(data.length === PAGE_SIZE);

			if (login) {
				setSecret(credential);
				K('');
			}

		} catch (e) {
			if (mounted.current) E(e.message);
		}
		finally {
			lock.current = false;
			if (mounted.current) B('');
		}
	}

	async function review(row, destination) {
		if (lock.current || destination === status) return;
		lock.current = true;
		setReviewing(row.id);
		E('');
		try {
			await req(`/admin/review/${row.id}?status=${destination}`, { method: 'POST', headers });
			if (!mounted.current) return;
			const remaining = rows.filter(r => r.id !== row.id);
			R(remaining);
			setTotals(t => ({ ...t, [status]: Math.max(0, t[status] - 1), [destination]: t[destination] + 1 }));

			// Refill only when the visible queue is exhausted, not after every review.
			if (!remaining.length) {
				try {
					let o = offset;
					let data = await fetchPage(status, o, headers);
					if (!data.length && o > 0) {
						o = 0;
						data = await fetchPage(status, o, headers);
					}
					if (mounted.current) {
						R(data);
						O(o);
						setFullPage(data.length === PAGE_SIZE);
					}
				} catch (e) {
					if (mounted.current) E('Review saved. Refresh to load more samples: ' + e.message);
				}
			}
		} catch (e) {
			if (mounted.current) E(e.message);
		}
		finally {
			lock.current = false;
			if (mounted.current) setReviewing('');
		}
	}

	async function removeWriter() {
		if (lock.current) return;
		const id = window.prompt('Enter the full writer ID to delete');
		if (!id || !window.confirm('Permanently delete this writer and all their drawings?')) return;
		lock.current = true;
		B('Deleting writer…');
		E('');
		try {
			await req(`/admin/writer/${encodeURIComponent(id)}`, { method: 'DELETE', headers });
			if (!mounted.current) return;
			R(old => old.filter(r => r.writer !== id));
			try {
				const [data, counts] = await Promise.all([fetchPage(status, 0, headers), req('/admin/stats', { headers }).then(r => r.json())]);
				if (mounted.current) {
					R(data);
					O(0);
					setFullPage(data.length === PAGE_SIZE);
					setTotals(summarizeStats(counts));
				}
			} catch (e) {
				if (mounted.current) E('Writer deleted. Refresh dashboard: ' + e.message);
			}
		} catch (e) {
			if (mounted.current) E(e.message);
		}
		finally {
			lock.current = false;
			if (mounted.current) B('');
		}
	}

	async function download() {
		if (lock.current) return;
		lock.current = true;
		B('Preparing ZIP…');
		E('');
		try {
			const blob = await (await req('/admin/export', { headers })).blob();
			if (!mounted.current) return;
			const url = URL.createObjectURL(blob), a = document.createElement('a');
			a.href = url;
			a.download = 'mathscript-dataset.zip';
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (e) {
			if (mounted.current) E(e.message);
		}
		finally {
			lock.current = false;
			if (mounted.current) B('');
		}
	}

	function logout() {
		if (lock.current) return;
		setSecret('');
		K('');
		R([]);
		setTotals(emptyTotals());
		U('pending');
		O(0);
		setFullPage(false);
		E('');
	}

	if (!secret) return <main>
		<h1>Dataset review</h1>
		<section>
			<form onSubmit={e => {
				e.preventDefault();
				if (key.trim()) load('pending', 0, key.trim(), true);
			}}>
				<input
					type="password"
					placeholder="Admin key"
					aria-label="Admin key"
					value={key}
					disabled={blocked}
					onChange={e => K(e.target.value)}
				/>
				<button className="primary" disabled={blocked || !key.trim()}>
					{busy || 'Load dashboard'}
				</button>
			</form>
			{error && <p role="alert" className="error">
				{error}
			</p>}
		</section>
	</main>;

	return <main>
		<h1>Dataset review</h1>
		<section>
			<button disabled={blocked} onClick={() => load(status, 0)}>Refresh dashboard</button>
			<button disabled={blocked} onClick={download}>Export approved ZIP</button>
			<button disabled={blocked} onClick={removeWriter}>Delete writer data</button>
			<button disabled={blocked} onClick={logout}>Logout</button>
			{busy && <p role="status">
				{busy}
			</p>}
			{error && <p role="alert" className="error">
				{error}
			</p>}
		</section>
		<div className="stats" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
			{STATUSES.map(s => <div key={s} style={{ textAlign: 'center', borderTop: `3px solid ${{ pending: '#b7791f', approved: '#205b40', rejected: '#a32929' }[s]}` }}>
				<small style={{ textTransform: 'capitalize' }}>
					{s}
				</small>
				<b>
					{totals[s].toLocaleString()}
				</b>
			</div>)}
		</div>
		<div className="actions">
			<div>
				{STATUSES.map(s => <button
					key={s}
					disabled={blocked}
					aria-pressed={status === s}
					className={status === s ? 'primary' : ''}
					onClick={() => {
						if (s !== status) load(s, 0);
					}}
					style={{ textTransform: 'capitalize' }}
				>
					{s}
				</button>)}
			</div>
			<small>{rows.length} samples shown</small>
			<div>
				<button disabled={blocked || !offset} onClick={() => load(status, Math.max(0, offset - PAGE_SIZE))}>Previous</button>
				<button disabled={blocked || !fullPage || !rows.length} onClick={() => load(status, offset + rows.length)}>Next</button>
			</div>
		</div>
		{!rows.length && !busy && <p>No {status} samples to display. Refresh to check for new samples.</p>}
		<div className="reviews">
			{rows.map(r => <article key={r.id}>
				<Preview id={r.id} secret={secret} />
				<b>Expected: {r.symbol}</b>
				<small>
					{SYMBOL_NAMES[r.symbol]}
				</small>
				<small>{r.method} · {r.writer.slice(0, 8)}</small>
				{status !== 'approved' && <button disabled={blocked} onClick={() => review(r, 'approved')}>Approve</button>}
				{status !== 'rejected' && <button disabled={blocked} onClick={() => review(r, 'rejected')}>Reject</button>}
				{reviewing === r.id && <small role="status">Saving…</small>}
			</article>)}
		</div>
	</main>;
}

function Preview({ id, secret }) {
	const target = useRef(null);
	const [visible, setVisible] = useState(false);
	const [url, U] = useState('');
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		if (visible) return;
		if (!('IntersectionObserver' in window)) {
			setVisible(true);
			return;
		}
		const observer = new IntersectionObserver(entries => {
			if (entries.some(e => e.isIntersecting)) {
				setVisible(true);
				observer.disconnect();
			}
		}, { rootMargin: '200px' });
		if (target.current) observer.observe(target.current);
		return () => observer.disconnect();
	}, [visible]);

	useEffect(() => {
		if (!visible) return;
		const controller = new AbortController();
		let active = true, objectUrl;
		U('');
		setFailed(false);
		req('/admin/image/' + id, { headers: { 'X-Admin-Key': secret }, signal: controller.signal })
			.then(r => r.blob()).then(blob => {
				if (active) {
					objectUrl = URL.createObjectURL(blob);
					U(objectUrl);
				}
			}).catch(e => {
				if (active && e.name !== 'AbortError') setFailed(true);
			});

		return () => {
			active = false;
			controller.abort();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [visible, id, secret, attempt]);


	return <div ref={target} style={{ aspectRatio: '480 / 280', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f4f5ef', borderRadius: 8, overflow: 'hidden', marginBottom: 8 }}>
		{failed ? <button onClick={() => setAttempt(n => n + 1)}>Retry image</button> : url ? <img
			src={url}
			alt="Submitted drawing"
			style={{ width: '100%', height: '100%', objectFit: 'contain' }}
			onError={() => setFailed(true)}
		/> : <small>
			{visible ? 'Loading image…' : 'Image preview'}
		</small>}
	</div>;
}
createRoot(document.getElementById('root')).render(<App />);
