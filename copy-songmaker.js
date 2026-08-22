import fs from 'fs';
import path from 'path';

const sourceFile = path.resolve('client/public/index.html');
const destFile = path.resolve('dist/public/songmaker.html');

// Wait a bit for build to complete
setTimeout(() => {
  if (fs.existsSync(sourceFile)) {
    fs.copyFileSync(sourceFile, destFile);
    console.log('Copied songmaker.html to dist/public/');
  }
}, 1000);
