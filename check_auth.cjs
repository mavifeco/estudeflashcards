const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  
  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log('PAGE ERROR:', msg.text());
    }
  });

  page.on('pageerror', error => {
    console.log('PAGE EXCEPTION:', error.message, '\n', error.stack);
  });

  await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' });
  
  await page.evaluate(() => {
    localStorage.setItem('authToken', 'fake-token-for-testing');
    // Mock fetch to prevent 500 errors from crashing hooks
    window.originalFetch = window.fetch;
    window.fetch = async (url, options) => {
      console.log('Intercepted fetch:', url);
      return {
        ok: true,
        json: async () => ({})
      };
    };
  });

  await page.reload({ waitUntil: 'networkidle0' });

  // Wait a bit to see if any renders crash
  await new Promise(r => setTimeout(r, 2000));
  
  // Try switching to Estudar tab
  try {
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('button'));
      const studyTab = tabs.find(b => b.textContent.includes('Estudar'));
      if (studyTab) studyTab.click();
    });
    await new Promise(r => setTimeout(r, 2000));
  } catch (e) {
    console.log('Could not click Study tab', e);
  }

  await browser.close();
})();
