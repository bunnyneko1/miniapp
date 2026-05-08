import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

// Telegram WebApp setup
const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  // Match our dark gold theme
  try {
    tg.setHeaderColor('#0d0b08');
    tg.setBackgroundColor('#0d0b08');
  } catch (e) {
    // older Telegram versions may not support these
  }
  // Disable vertical swipe-to-close on iOS so scrolling feels native
  try { tg.disableVerticalSwipes && tg.disableVerticalSwipes(); } catch (e) {}
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
