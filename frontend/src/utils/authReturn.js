export function safeReturn(value, fallback = '/') {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') && !Array.from(value).some(char => char.charCodeAt(0) < 32) ? value : fallback
}

// Preserve explicit destinations such as invitations, even for first-time accounts.
export function afterAuth(value, isNew) {
  const target = safeReturn(value)
  return isNew && target === '/' ? '/memorials/new?welcome=1' : target
}
