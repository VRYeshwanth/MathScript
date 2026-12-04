const API_BASE = import.meta.env.VITE_API_URL || '/api';

export async function req(path, options = {}) {
  const response = await fetch(API_BASE + path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.detail || response.statusText || 'Request failed');
    error.status = response.status;
    throw error;
  }
  return response;
}

export async function registerWriter() {
  const response = await req('/writers', {
    method: 'POST',
    body: new URLSearchParams({ consent: 'true' }),
  });
  return response.json();
}

export async function fetchTask(writerId, signal) {
  const response = await req(`/task/${encodeURIComponent(writerId)}`, { signal });
  return response.json();
}

export async function submitDrawing({ blob, writer, taskId, method }) {
  const form = new FormData();
  form.append('image', blob, 'drawing.png');
  form.append('writer', writer);
  form.append('task_id', taskId);
  form.append('method', method);
  const response = await req('/submit', { method: 'POST', body: form });
  return response.json();
}

export async function fetchAdminSamples(status, offset, secret, signal) {
  const response = await req(
    `/admin/samples?status=${encodeURIComponent(status)}&offset=${offset}`,
    {
      headers: { 'X-Admin-Key': secret },
      signal,
    }
  );
  return response.json();
}

export async function fetchAdminStats(secret, signal) {
  const response = await req('/admin/stats', {
    headers: { 'X-Admin-Key': secret },
    signal,
  });
  return response.json();
}

export async function fetchAdminImageBlob(sampleId, secret, signal) {
  const response = await req(`/admin/image/${encodeURIComponent(sampleId)}`, {
    headers: { 'X-Admin-Key': secret },
    signal,
  });
  return response.blob();
}

export async function reviewSample(sampleId, destination, secret) {
  const response = await req(
    `/admin/review/${encodeURIComponent(sampleId)}?status=${encodeURIComponent(destination)}`,
    {
      method: 'POST',
      headers: { 'X-Admin-Key': secret },
    }
  );
  return response.json();
}

export async function deleteWriter(writerId, secret) {
  const response = await req(`/admin/writer/${encodeURIComponent(writerId)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Key': secret },
  });
  return response.json();
}

export async function exportApprovedDataset(secret) {
  const response = await req('/admin/export', {
    headers: { 'X-Admin-Key': secret },
  });
  return response.blob();
}
