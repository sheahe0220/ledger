// Runs before first paint so dark mode does not flash white.
(function () { try { var t = localStorage.getItem('ledgerTheme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {} })();
