const nodeEnv = process.env.NODE_ENV || 'development';

export const logger = {
  info(message, fields = {}) {
    write('info', message, fields);
  },
  warn(message, fields = {}) {
    write('warn', message, fields);
  },
  error(message, fields = {}) {
    write('error', message, fields);
  },
};

function write(level, message, fields) {
  const time = new Date().toISOString();

  if (nodeEnv === 'production') {
    const line = JSON.stringify({ time, level, message, ...fields });
    if (level === 'error') {
      console.error(line);
      return;
    }
    console.log(line);
    return;
  }

  const extra = Object.keys(fields).length ? ` ${JSON.stringify(fields)}` : '';
  const line = `${time} ${level} ${message}${extra}`;
  if (level === 'error') {
    console.error(line);
    return;
  }
  console.log(line);
}
