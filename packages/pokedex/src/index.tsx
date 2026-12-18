import React from 'react';
import ReactDOM from 'react-dom';
import '@forma/ui/tokens.css';
import '@forma/ui/styles.css';
import './index.css';
import reportWebVitals from './reportWebVitals';
import App from './App';
import * as serviceWorkerRegistration from './serviceWorkerRegistration';
import { offerUpdate, reloadWhenControllerChanges } from './pwa/updates';

ReactDOM.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
  document.getElementById('root')
);

// If you want your app to work offline and load faster, you can change
// unregister() to register() below. Note this comes with some pitfalls.
// Learn more about service workers: https://cra.link/PWA
if ('serviceWorker' in navigator) reloadWhenControllerChanges(navigator.serviceWorker);
serviceWorkerRegistration.register({
  onUpdate: (registration) => {
    if (registration.waiting) offerUpdate(registration.waiting);
  }
});

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
