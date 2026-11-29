const proxy = {
  '/api': process.env.ROBOCODE_BACKEND_URL || 'http://127.0.0.1:8000',
};

export default {server: {proxy}, preview: {proxy}};
