// NOVA wallet connection bridge — Reown AppKit 2.0.0 / BNB Smart Chain.
// This file only requests wallet connection and reads the public account/network.
// No transaction, message-signing, token approval, or payment method is called.
const appkitUrl = 'https://esm.sh/@reown/appkit@2.0.0?target=es2022';
const adapterUrl = 'https://esm.sh/@reown/appkit-adapter-wagmi@2.0.0?target=es2022';
const viemChainsUrl = 'https://esm.sh/viem@2.58.10/chains?target=es2022';

let appKit;
let initializing;

function publishWalletState() {
  if (!appKit) return;
  const account = appKit.getAccount('eip155');
  const chainId = appKit.getChainId();
  const walletInfo = appKit.getWalletInfo('eip155');
  window.dispatchEvent(new CustomEvent('nova-reown-wallet-state', {
    detail: {
      isConnected: Boolean(account?.isConnected && account?.address),
      address: account?.address || '',
      chainId: chainId ?? '',
      walletName: walletInfo?.name || ''
    }
  }));
}

async function initialize() {
  if (appKit) return appKit;
  if (initializing) return initializing;
  initializing = (async () => {
    const [appkitModule, adapterModule, chainModule] = await Promise.all([
      import(appkitUrl),
      import(adapterUrl),
      import(viemChainsUrl)
    ]);
    const { createAppKit } = appkitModule;
    const { WagmiAdapter } = adapterModule;
    const { bsc } = chainModule;
    const projectId = '1f2a9e2796eb4c9ba3f54a3e450321d9';
    const networks = [bsc];
    const metadata = {
      name: 'NOVA',
      description: 'NOVA official website — wallet address connection only',
      url: window.location.origin,
    };
    const wagmiAdapter = new WagmiAdapter({ projectId, networks });
    appKit = createAppKit({
      adapters: [wagmiAdapter],
      networks,
      defaultNetwork: bsc,
      projectId,
      metadata,
      themeMode: 'light',
      themeVariables: {
        '--w3m-accent': '#1769aa',
        '--w3m-border-radius-master': '12px'
      },
      features: {
        analytics: false,
        swaps: false,
        onramp: false,
        receive: false,
        send: false,
        email: false,
        socials: false,
        history: false,
        pay: false
      },
      enableWalletConnect: true,
      enableInjected: true,
      enableEIP6963: true,
      enableNetworkSwitch: true,
      allowUnsupportedChain: false,
      enableWalletGuide: false,
      debug: false,
      allWallets: 'SHOW',
      featuredWalletIds: [
        'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
        '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
        '18388be9ac2d02726dbac9777c96efaac06d744b2f6d580fccdd4127a6d01fd1', // Rabby
        '1aedbcfc1f31aade56ca34c38b0a1607b41cccfa3de93c946ef3b4ba2dfab11c'  // OneKey
      ]
    });
    appKit.subscribeAccount(publishWalletState, 'eip155');
    appKit.subscribeNetwork(publishWalletState);
    appKit.subscribeWalletInfo(publishWalletState, 'eip155');
    publishWalletState();
    return appKit;
  })();
  try { return await initializing; }
  catch (error) { initializing = undefined; throw error; }
}

window.NOVA_REOWN_CONNECT = async function (requestedWalletName) {
  window.dispatchEvent(new CustomEvent('nova-reown-connecting', {
    detail: { walletName: requestedWalletName || '' }
  }));
  const kit = await initialize();
  await kit.open({ view: 'Connect', namespace: 'eip155' });
};

// Initialize the AppKit bridge on page load so account state is restored if possible.
initialize().catch(error => {
  window.dispatchEvent(new CustomEvent('nova-reown-init-error', {
    detail: { message: error?.message || 'Reown initialization failed.' }
  }));
});
