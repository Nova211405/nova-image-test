/*
 * NOVA wallet connection test — replacement for assets/nova-wallet.js
 * Purpose: connect only and display a public address on BNB Smart Chain.
 * No signing, payment, contract write, or transaction methods are called.
 *
 * Uses EIP-6963 / injected EIP-1193 providers when available.
 * Uses WalletConnect Ethereum Provider for cross-browser/mobile QR fallback.
 */
'use strict';

const NOVA_WC_PROJECT_ID = '1f2a9e2796eb4c9ba3f54a3e450321d9';
const NOVA_CHAIN_ID = '0x38'; // BNB Smart Chain
const NOVA_CHAIN_DECIMAL = 56;
const WC_PROVIDER_URL =
  'https://esm.sh/@walletconnect/ethereum-provider@2.21.1?bundle&external=@reown/appkit&target=es2022';
const QR_CODE_URL = 'https://esm.sh/qrcode@1.5.4?bundle&target=es2022';

const byId = (id) => document.getElementById(id);
const modal = byId('walletModal');
const modalMessage = byId('walletModalMessage');
const connectionStatus = byId('walletConnectionStatus');
const pickerButton = byId('walletPickerBtn');
const closeButton = byId('walletModalClose');

let activeProvider = null;
let activeWalletName = '';
let activeAccount = '';
let activeChainId = '';
let wcProviderPromise = null;
let qrCodeModulePromise = null;
let qrContainer = null;
let pendingConnect = false;
const announcedProviders = [];

function setMessage(message) {
  if (modalMessage) modalMessage.textContent = message;
  if (connectionStatus && !activeAccount) {
    connectionStatus.textContent = message;
  }
}

function shortAddress(address) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '';
}

function chainName(chainId) {
  if (!chainId) return 'Network unknown';
  const normalized = String(chainId).toLowerCase();
  if (normalized === NOVA_CHAIN_ID) return 'BNB Smart Chain';
  if (normalized === '0x61') return 'BNB Smart Chain Testnet';
  return `Other network (${normalized})`;
}

function renderConnected() {
  if (!activeAccount) return;
  const network = chainName(activeChainId);
  const networkNote =
    String(activeChainId).toLowerCase() === NOVA_CHAIN_ID
      ? ''
      : ' Please switch to BNB Smart Chain in your wallet; this page will not switch networks automatically.';
  if (connectionStatus) {
    connectionStatus.textContent =
      `Connected: ${shortAddress(activeAccount)} · ${network}. ` +
      'Public address only; no transaction was signed.' + networkNote;
  }
  if (pickerButton) pickerButton.textContent = shortAddress(activeAccount);
  if (modalMessage) {
    modalMessage.textContent =
      `Connected: ${activeAccount} · ${network}. No transaction was signed.` +
      networkNote;
  }
}

function providerLabel(entry) {
  const info = entry && entry.info ? entry.info : {};
  const provider = entry && entry.provider ? entry.provider : entry;
  const text = [
    info.name,
    info.rdns,
    provider && provider.name,
    provider && provider.walletName
  ].filter(Boolean).join(' ').toLowerCase();

  if (text.includes('rabby') || (provider && provider.isRabby)) return 'Rabby';
  if (text.includes('trust') || (provider && (provider.isTrust || provider.isTrustWallet))) return 'Trust Wallet';
  if (text.includes('onekey') || text.includes('one key') || (provider && provider.isOneKey)) return 'OneKey';
  if (text.includes('metamask') || (provider && provider.isMetaMask)) return 'MetaMask';
  return '';
}

function allInjectedProviders() {
  const found = [];
  for (const entry of announcedProviders) {
    if (entry && entry.provider && typeof entry.provider.request === 'function') {
      found.push({ provider: entry.provider, name: providerLabel(entry), info: entry.info || {} });
    }
  }

  const root = window.ethereum;
  if (root) {
    const list = Array.isArray(root.providers) && root.providers.length
      ? root.providers
      : [root];
    for (const provider of list) {
      if (provider && typeof provider.request === 'function' &&
          !found.some((item) => item.provider === provider)) {
        found.push({ provider, name: providerLabel({ provider }), info: {} });
      }
    }
  }
  return found;
}

function discoverInjectedProviders() {
  try {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  } catch (_) {}
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(allInjectedProviders()), 300);
  });
}

function matchingProvider(walletName, providers) {
  const matches = providers.filter((item) => item.name === walletName);
  if (matches.length) return matches[0].provider;

  // If the browser exposes exactly one unbranded provider, use it only as a
  // generic injected wallet; never mislabel a known different wallet.
  const unbranded = providers.filter((item) => !item.name);
  if (providers.length === 1 && unbranded.length === 1) return unbranded[0].provider;
  return null;
}

async function connectInjected(walletName, provider) {
  setMessage(`Waiting for ${walletName} approval…`);
  const accounts = await provider.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(accounts) || !accounts[0]) {
    throw new Error('The wallet did not return a public account address.');
  }
  activeProvider = provider;
  activeWalletName = walletName;
  activeAccount = accounts[0];
  activeChainId = await provider.request({ method: 'eth_chainId' });
  attachProviderEvents(provider);
  renderConnected();
  if (modal) modal.hidden = true;
}

function ensureQrContainer() {
  if (qrContainer) return qrContainer;
  const card = modal && modal.querySelector('.wallet-modal-card');
  if (!card) return null;
  qrContainer = document.createElement('div');
  qrContainer.id = 'novaWalletQrContainer';
  qrContainer.style.cssText =
    'display:none;margin:16px auto 0;padding:14px;border:1px solid #e8d9b8;' +
    'border-radius:12px;text-align:center;background:#fff;max-width:300px;';
  const title = document.createElement('div');
  title.textContent = 'Scan with your wallet app';
  title.style.cssText = 'font-weight:700;color:#102653;margin-bottom:10px;';
  const canvas = document.createElement('canvas');
  canvas.id = 'novaWalletQrCanvas';
  canvas.style.cssText = 'display:block;margin:0 auto;max-width:100%;';
  const fallback = document.createElement('div');
  fallback.id = 'novaWalletQrFallback';
  fallback.style.cssText = 'display:none;margin-top:8px;font-size:11px;word-break:break-all;color:#596982;';
  qrContainer.append(title, canvas, fallback);
  card.appendChild(qrContainer);
  return qrContainer;
}

async function showWalletConnectQr(uri) {
  const box = ensureQrContainer();
  if (!box) throw new Error('The wallet connection dialog is unavailable.');
  box.style.display = 'block';
  const canvas = byId('novaWalletQrCanvas');
  const fallback = byId('novaWalletQrFallback');
  fallback.style.display = 'none';
  try {
    if (!qrCodeModulePromise) qrCodeModulePromise = import(QR_CODE_URL);
    const qrModule = await qrCodeModulePromise;
    const QRCode = qrModule.default || qrModule;
    await QRCode.toCanvas(canvas, uri, { width: 240, margin: 2, errorCorrectionLevel: 'M' });
  } catch (error) {
    canvas.style.display = 'none';
    fallback.textContent = 'QR could not be rendered. WalletConnect URI: ' + uri;
    fallback.style.display = 'block';
    console.warn('[NOVA wallet] QR renderer unavailable:', error);
  }
}

async function getWalletConnectProvider() {
  if (!wcProviderPromise) {
    wcProviderPromise = import(WC_PROVIDER_URL).then(async (module) => {
      const EthereumProvider =
        module.EthereumProvider ||
        (module.default && module.default.EthereumProvider) ||
        module.default;

      if (!EthereumProvider || typeof EthereumProvider.init !== 'function') {
        throw new Error('WalletConnect provider could not be initialized from the CDN.');
      }

      // Only address/account discovery methods are proposed to the wallet.
      // No signing, token approval, or transaction methods are requested.
      return EthereumProvider.init({
        projectId: NOVA_WC_PROJECT_ID,
        optionalChains: [NOVA_CHAIN_DECIMAL],
        showQrModal: false,
        optionalMethods: ['eth_accounts', 'eth_requestAccounts'],
        optionalEvents: ['accountsChanged', 'chainChanged', 'disconnect', 'connect'],
        rpcMap: {
          [NOVA_CHAIN_DECIMAL]: 'https://bsc-dataseed.binance.org/'
        },
        metadata: {
          name: 'NOVA',
          description: 'NOVA public wallet address connection',
          url: 'https://nova211405.github.io/nova-image-test/',
          icons: []
        }
      });
    }).catch((error) => {
      wcProviderPromise = null;
      throw error;
    });
  }
  return wcProviderPromise;
}
function attachProviderEvents(provider) {
  if (!provider || typeof provider.on !== 'function') return;

  provider.on('accountsChanged', (accounts) => {
    activeAccount = Array.isArray(accounts) && accounts[0] ? accounts[0] : '';
    if (activeAccount) {
      renderConnected();
    } else {
      activeProvider = null;
      activeWalletName = '';
      if (pickerButton) pickerButton.textContent = 'Connect Wallet';
      if (connectionStatus) {
        connectionStatus.textContent = 'Wallet disconnected. No transaction was made.';
      }
      if (modalMessage) modalMessage.textContent = 'Wallet disconnected.';
    }
  });

  provider.on('chainChanged', (chainId) => {
    activeChainId = String(chainId);
    if (activeAccount) renderConnected();
  });

  provider.on('disconnect', () => {
    activeProvider = null;
    activeAccount = '';
    activeChainId = '';
    activeWalletName = '';
    if (pickerButton) pickerButton.textContent = 'Connect Wallet';
    if (connectionStatus) connectionStatus.textContent = 'Wallet disconnected.';
    if (modalMessage) modalMessage.textContent = 'Wallet disconnected.';
  });
}

async function connectWalletConnect(walletName) {
  setMessage(
    `${walletName} was not detected as an extension in this browser. ` +
    'A QR connection will let you use the wallet on your phone or another device.'
  );

  const provider = await getWalletConnectProvider();
  activeProvider = provider;
  activeWalletName = 'WalletConnect';

  if (typeof provider.on === 'function') {
    provider.on('display_uri', (uri) => {
      showWalletConnectQr(uri).catch((error) => {
        setMessage(error && error.message ? error.message : 'Could not display WalletConnect QR.');
      });
    });
  }

  pendingConnect = true;
  // connect() waits for the user to scan the QR and approve the address-only session.
  await provider.connect();
  pendingConnect = false;

  const accounts = await provider.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(accounts) || !accounts[0]) {
    throw new Error('WalletConnect connected but returned no public address.');
  }

  activeAccount = accounts[0];
  activeChainId = await provider.request({ method: 'eth_chainId' });
  attachProviderEvents(provider);
  renderConnected();
  if (modal) modal.hidden = true;
  if (qrContainer) qrContainer.style.display = 'none';
}
async function connectWallet(walletName) {
  if (!walletName) return;
  setMessage(`Checking for ${walletName} in this browser…`);

  try {
    const providers = await discoverInjectedProviders();
    const provider = matchingProvider(walletName, providers);

    if (provider) {
      await connectInjected(walletName, provider);
      return;
    }

    await connectWalletConnect(walletName);
  } catch (error) {
    pendingConnect = false;
    const message = error && error.code === 4001
      ? 'Connection was cancelled in the wallet.'
      : (error && error.message ? error.message : 'Wallet connection failed.');
    setMessage(message);
  }
}

function openModal() {
  if (activeAccount) {
    renderConnected();
    return;
  }
  if (modal) modal.hidden = false;
  setMessage(
    'Choose a wallet. This page requests only your public address; ' +
    'it does not sign messages, approve tokens, or send transactions.'
  );
}

function initialize() {
  if (!pickerButton || !modal || !modalMessage || !connectionStatus) {
    console.error('[NOVA wallet] Required wallet UI elements were not found.');
    return;
  }

  window.addEventListener('eip6963:announceProvider', (event) => {
    const detail = event && event.detail;
    if (detail && detail.provider && !announcedProviders.some(
      (item) => item.provider === detail.provider
    )) {
      announcedProviders.push(detail);
    }
  });

  pickerButton.addEventListener('click', openModal);
  if (closeButton) closeButton.addEventListener('click', () => {
    modal.hidden = true;
    if (qrContainer) qrContainer.style.display = 'none';
  });
  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      modal.hidden = true;
      if (qrContainer) qrContainer.style.display = 'none';
    }
  });

  document.querySelectorAll('[data-wallet]').forEach((button) => {
    button.addEventListener('click', () => connectWallet(button.dataset.wallet));
  });

  connectionStatus.textContent =
    'Wallet not connected. Connection shares only your public address; purchases remain disabled.';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize, { once: true });
} else {
  initialize();
}
