const { app, BrowserWindow, dialog } = require('electron');
const http = require('http');
const { startServer, PORT } = require('./server');

let mainWindow;

function waitForServer(url, attempts = 40) {
  return new Promise((resolve, reject) => {
    let remaining = attempts;

    const check = () => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve();
      });

      request.on('error', () => {
        remaining -= 1;
        if (remaining <= 0) {
          reject(new Error(`Server did not start at ${url}`));
          return;
        }
        setTimeout(check, 250);
      });

      request.setTimeout(1000, () => {
        request.destroy();
      });
    };

    check();
  });
}

async function createWindow() {
  const appUrl = `http://127.0.0.1:${PORT}`;

  try {
    startServer();
    await waitForServer(`${appUrl}/api/health`);
  } catch (error) {
    dialog.showErrorBox('MTO App could not start', error.message);
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    title: 'MTO Fleet Management',
    autoHideMenuBar: true,
    backgroundColor: '#F3F4F6',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  await mainWindow.loadURL(appUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
