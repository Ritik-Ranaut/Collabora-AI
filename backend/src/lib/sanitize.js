export function sanitize(value) {
  return String(value ?? '')
    .replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://[redacted]')
    .replace(/rediss?:\/\/\S+/gi, 'redis://[redacted]');
}
