'use strict';

// A small site with known broken links, for testing the CI examples.
// node scripts/ci-examples/site.js <port>
const http = require('http');

const PAGES = {
  '/': '<title>Home</title><h1>Home</h1><a href="/ok">OK</a> <a href="/moved">Moved</a> <a href="/gone">Gone</a> <a href="/error">Error</a>',
  '/ok': '<title>OK</title><h1>OK</h1><a href="/">Home</a>'
};

const server = http.createServer((req, res) => {
  const pathname = req.url.split('?')[0];
  if (PAGES[pathname]) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(PAGES[pathname]);
  } else if (pathname === '/moved') {
    res.writeHead(301, { 'Location': '/ok' });
    return res.end();
  } else if (pathname === '/error') {
    res.writeHead(500);
    return res.end();
  }

  res.writeHead(404);
  res.end();
});

server.listen(Number(process.argv[2] || 8080), '0.0.0.0', () => {
  console.log(`Test site on port ${server.address().port}`);
});
