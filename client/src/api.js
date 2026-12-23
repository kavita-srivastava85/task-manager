const TOKEN_KEY = 'tm_token';

/** Empty in local dev. `/iqtzoneapps/discussions` in the production build. */
export const appBase = String(import.meta.env.BASE_URL || '/').replace(/\/$/, '');

export function appUrl(path) {
  if (!path) return appBase || '/';
  if (/^https?:\/\//i.test(path) || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (appBase && (normalized === appBase || normalized.startsWith(`${appBase}/`))) {
    return normalized;
  }
  return `${appBase}${normalized}`;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const isForm = options.body instanceof FormData;
  if (!isForm && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(appUrl(path), {
    cache: 'no-store',
    ...options,
    headers,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected response' };
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    err.code = data?.code;
    err.upgradeUrl = data?.upgradeUrl;
    err.isPrimary = data?.isPrimary;
    throw err;
  }
  return data;
}

const PLAN_MESSAGE_KEY = 'discussions-plan-message';

export function openPlanPage(err) {
  const code = String(err?.code || '');
  if (code.startsWith('SUBSCRIPTION') && err?.message) {
    sessionStorage.setItem(
      PLAN_MESSAGE_KEY,
      JSON.stringify({
        message: err.message,
        upgradeUrl: err.upgradeUrl || '',
      }),
    );
  }
  return false;
}

export function takePlanMessage() {
  const raw = sessionStorage.getItem(PLAN_MESSAGE_KEY);
  if (!raw) return { message: '', upgradeUrl: '' };
  sessionStorage.removeItem(PLAN_MESSAGE_KEY);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.message) {
      return {
        message: String(parsed.message),
        upgradeUrl: String(parsed.upgradeUrl || ''),
      };
    }
  } catch {
    // Older builds stored the sentence on its own.
  }
  return { message: raw, upgradeUrl: '' };
}

export const api = {
  authStatus: () => request('/api/auth/status'),
  adminSignup: (payload) =>
    request('/api/auth/admin/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (email, password, options = {}) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        role: options.role || undefined,
      }),
    }),
  me: () => request('/api/auth/me'),
  forgotPassword: (email) =>
    request('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (payload) =>
    request('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listEmployees: () => request('/api/admin/employees'),
  createEmployee: (payload) =>
    request('/api/admin/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteEmployee: (id) =>
    request(`/api/admin/employees/${id}`, { method: 'DELETE' }),
  deleteAllEmployees: () =>
    request('/api/admin/employees', { method: 'DELETE' }),
  setEmployeeRole: (id, role) =>
    request(`/api/admin/employees/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  getAccount: () => request('/api/account'),
  getProfile: (id) => request(`/api/users/${id}/profile`),
  uploadAvatar: (formData) =>
    request('/api/account/avatar', { method: 'POST', body: formData }),
  changePassword: (payload) =>
    request('/api/account/password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProfile: (payload) =>
    request('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listUsers: () => request('/api/users'),
  listPosts: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.mine) qs.set('mine', '1');
    if (params.view) qs.set('view', params.view);
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/api/posts${suffix}`);
  },
  getPost: (id) => request(`/api/posts/${id}`),
  createPost: (formData) =>
    request('/api/posts', { method: 'POST', body: formData }),
  createReply: (postId, formData) =>
    request(`/api/posts/${postId}/replies`, {
      method: 'POST',
      body: formData,
    }),
  acceptReply: (postId, replyId) =>
    request(`/api/posts/${postId}/replies/${replyId}/accept`, {
      method: 'POST',
    }),
  closePost: (postId) =>
    request(`/api/posts/${postId}/close`, { method: 'POST' }),
  reopenPost: (postId) =>
    request(`/api/posts/${postId}/reopen`, { method: 'POST' }),
  updatePost: (postId, formDataOrBody) => {
    // POST keeps multipart fields intact through the App Zone PHP proxy.
    // PATCH multipart arrives empty there, and save then fails with Message required.
    if (formDataOrBody instanceof FormData) {
      return request(`/api/posts/${postId}`, {
        method: 'POST',
        body: formDataOrBody,
      });
    }
    const fd = new FormData();
    fd.append('body', formDataOrBody);
    return request(`/api/posts/${postId}`, { method: 'POST', body: fd });
  },
  deletePost: (postId) =>
    request(`/api/posts/${postId}`, { method: 'DELETE' }),
  updateReply: (postId, replyId, formDataOrBody) => {
    if (formDataOrBody instanceof FormData) {
      return request(`/api/posts/${postId}/replies/${replyId}`, {
        method: 'POST',
        body: formDataOrBody,
      });
    }
    const fd = new FormData();
    fd.append('body', formDataOrBody);
    return request(`/api/posts/${postId}/replies/${replyId}`, {
      method: 'POST',
      body: fd,
    });
  },
  deleteReply: (postId, replyId) =>
    request(`/api/posts/${postId}/replies/${replyId}`, {
      method: 'DELETE',
    }),
  toggleReaction: (payload) =>
    request('/api/reactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listNotifications: () => request('/api/notifications'),
  markNotificationRead: (id) =>
    request(`/api/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () =>
    request('/api/notifications/read-all', { method: 'POST' }),
  listTodaysThoughts: () => request('/api/thoughts/today'),
  createThought: (body) =>
    request('/api/thoughts', {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  getOverview: () => request('/api/overview'),
  bookmarkPost: (id) =>
    request(`/api/posts/${id}/bookmark`, { method: 'POST' }),
  listDrafts: () => request('/api/drafts'),
  createDraft: (payload) =>
    request('/api/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDraft: (id, payload) =>
    request(`/api/drafts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteDraft: (id) =>
    request(`/api/drafts/${id}`, { method: 'DELETE' }),
  listArticles: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.sort) qs.set('sort', params.sort);
    if (params.category) qs.set('category', params.category);
    if (params.mine) qs.set('mine', '1');
    if (params.saved) qs.set('saved', '1');
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/api/articles${suffix}`);
  },
  getArticle: (id) => request(`/api/articles/${id}`),
  createArticle: (formDataOrPayload) => {
    if (formDataOrPayload instanceof FormData) {
      return request('/api/articles', {
        method: 'POST',
        body: formDataOrPayload,
      });
    }
    return request('/api/articles', {
      method: 'POST',
      body: JSON.stringify(formDataOrPayload),
    });
  },
  updateArticle: (id, formDataOrPayload) => {
    if (formDataOrPayload instanceof FormData) {
      return request(`/api/articles/${id}`, {
        method: 'PATCH',
        body: formDataOrPayload,
      });
    }
    return request(`/api/articles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(formDataOrPayload),
    });
  },
  likeArticle: (id) =>
    request(`/api/articles/${id}/like`, { method: 'POST' }),
  bookmarkArticle: (id) =>
    request(`/api/articles/${id}/bookmark`, { method: 'POST' }),
  downloadArticleUrl: (id) => appUrl(`/api/articles/${id}/download`),
  deleteArticle: (id) =>
    request(`/api/articles/${id}`, { method: 'DELETE' }),
  listApprovals: () => request('/api/admin/approvals'),
  decidePostApproval: (id, decision) =>
    request(`/api/admin/approvals/posts/${id}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  decideArticleApproval: (id, decision) =>
    request(`/api/admin/approvals/articles/${id}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  getRewards: () => request('/api/rewards'),
  getRewardDetail: (key) => request(`/api/rewards/${encodeURIComponent(key)}`),
  attachmentUrl: (id, { inline = false } = {}) =>
    appUrl(`/api/attachments/${id}${inline ? '?inline=1' : ''}`),
  articleAttachmentUrl: (id, { inline = false } = {}) =>
    appUrl(`/api/article-attachments/${id}${inline ? '?inline=1' : ''}`),
};
