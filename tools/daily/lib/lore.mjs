// lore.mjs — days the whole market remembers, for the reveal: "this was during ...". Dates are UTC and inclusive. A note
// is attached after a chart is picked and is never read by the rule that picks it. Each line states when a chart was,
// nothing about what the market did.
export const LORE = [
  { from: '2020-03-12', to: '2020-03-13', text: 'the covid crash of march 2020' },
  { from: '2020-05-11', to: '2020-05-11', text: "bitcoin's third halving" },
  { from: '2021-02-08', to: '2021-02-08', text: 'the day tesla said it had bought bitcoin' },
  { from: '2021-04-14', to: '2021-04-14', text: 'the day coinbase went public' },
  { from: '2021-05-19', to: '2021-05-19', text: 'the may 19, 2021 crash' },
  { from: '2021-09-07', to: '2021-09-07', text: 'the day bitcoin became legal tender in el salvador' },
  { from: '2021-11-10', to: '2021-11-10', text: "the day of bitcoin's 2021 high" },
  { from: '2021-12-04', to: '2021-12-04', text: 'the december 4, 2021 flash crash' },
  { from: '2022-05-09', to: '2022-05-12', text: 'the terra / luna collapse' },
  { from: '2022-06-13', to: '2022-06-13', text: 'the day celsius froze withdrawals' },
  { from: '2022-09-15', to: '2022-09-15', text: 'the ethereum merge' },
  { from: '2022-11-08', to: '2022-11-11', text: 'the week ftx collapsed' },
  { from: '2023-03-10', to: '2023-03-13', text: 'the silicon valley bank weekend' },
  { from: '2023-10-16', to: '2023-10-16', text: 'the day of the false etf-approval headline' },
  { from: '2024-01-10', to: '2024-01-11', text: 'the spot bitcoin etf approval' },
  { from: '2024-04-20', to: '2024-04-20', text: "bitcoin's fourth halving" },
  { from: '2024-08-05', to: '2024-08-05', text: 'the august 5, 2024 global sell-off' },
  { from: '2024-11-05', to: '2024-11-06', text: 'the 2024 US election' },
  { from: '2024-12-05', to: '2024-12-05', text: 'the day bitcoin first crossed $100k' },
  { from: '2025-02-21', to: '2025-02-21', text: 'the day of the bybit hack' },
  { from: '2025-04-02', to: '2025-04-09', text: 'the april 2025 tariff shock' },
  { from: '2025-10-10', to: '2025-10-11', text: 'the october 10, 2025 liquidation cascade' },
];

// What a coin is called at the reveal.
export const NAMES = {
  BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', BNB: 'BNB', DOGE: 'Dogecoin', ADA: 'Cardano', LINK: 'Chainlink',
  AVAX: 'Avalanche', LTC: 'Litecoin', SUI: 'Sui', PEPE: 'Pepe', SHIB: 'Shiba Inu', WIF: 'dogwifhat', HYPE: 'Hyperliquid', TON: 'Toncoin',
};
