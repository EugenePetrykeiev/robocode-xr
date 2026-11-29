export async function adminApi(path, {method = 'GET', body, headers = {}} = {}) {
  const response = await fetch('/api/v1' + path, {
    method,
    headers: body === undefined ? headers : {'Content-Type': 'application/json', ...headers},
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = result?.detail;
    const message = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail[0]?.msg : detail?.message;
    const error = new Error(message || 'Не вдалося виконати запит. Спробуйте ще раз.');
    error.status = response.status;
    error.field = Array.isArray(detail) ? detail[0]?.loc?.at(-1) : detail?.field;
    throw error;
  }
  return result;
}
