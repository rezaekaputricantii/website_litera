const LITERA_SUPABASE_URL = 'https://ygtbxmhslohgofwwksjt.supabase.co';
const LITERA_SUPABASE_KEY = 'sb_publishable_ayyZ90SPYFKdWuuliWMr9g_GxUOxA9t';
const literaCatalogChannel = (typeof BroadcastChannel !== 'undefined')
    ? new BroadcastChannel('litera_sync')
    : null;

document.addEventListener('DOMContentLoaded', () => {
    applyCatalogTheme(localStorage.getItem('litera_theme') || 'light');
    checkUserSession();
    fetchLandingCatalog();
});

// ==========================================
// 0. SINKRONISASI THEME (DARK / LIGHT MODE)
// ==========================================
function applyCatalogTheme(themeName) {
    const isDark = String(themeName || '').toLowerCase() === 'dark';
    document.body.classList.toggle('dark-theme', isDark);
    document.body.classList.toggle('dark', isDark);
    try {
        localStorage.setItem('litera_theme', isDark ? 'dark' : 'light');
    } catch (_) {}
}

function toggleCatalogTheme() {
    const nextTheme = document.body.classList.contains('dark-theme') ? 'light' : 'dark';
    applyCatalogTheme(nextTheme);
    if (literaCatalogChannel) {
        try {
            literaCatalogChannel.postMessage({ type: 'theme-updated', theme: nextTheme });
        } catch (_) {}
    }
}

window.addEventListener('storage', (event) => {
    if (!event || !event.key) return;
    if (event.key === 'litera_theme' && event.newValue) {
        applyCatalogTheme(event.newValue);
    }
    if (['user', 'litera_user', 'currentUser', 'litera_current_user', 'token', 'isLoggedIn'].includes(event.key)) {
        checkUserSession();
    }
    if (['litera_books_cache', 'litera_catalog_books', 'litera_book_stock_status'].includes(event.key)) {
        fetchLandingCatalog();
    }
});

if (literaCatalogChannel) {
    literaCatalogChannel.onmessage = (event) => {
        if (!event.data || !event.data.type) return;
        if (event.data.type === 'theme-updated' && event.data.theme) {
            applyCatalogTheme(event.data.theme);
        } else if (event.data.type === 'catalog-updated') {
            fetchLandingCatalog();
        }
    };
}

// ==========================================
// 1. CEK SESI LOGIN (ADMIN & USER)
// ==========================================
function getAuthenticatedSession() {
    const keys = ['user', 'litera_user', 'currentUser', 'litera_current_user'];
    for (const k of keys) {
        try {
            const raw = localStorage.getItem(k) || sessionStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            const u = (parsed && parsed.user && typeof parsed.user === 'object') ? parsed.user : parsed;
            if (u && (u.email || u.nama || u.name)) {
                return u;
            }
        } catch (_) {}
    }

    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    const isLoggedIn = localStorage.getItem('isLoggedIn') === 'true' || localStorage.getItem('litera_is_logged_in') === 'true';
    if (token || isLoggedIn) {
        return {
            nama: localStorage.getItem('nama') || 'Pengguna Litera',
            email: localStorage.getItem('email') || '',
            role: localStorage.getItem('role') || 'user',
            token: token || 'active-session'
        };
    }

    return null;
}

function checkUserSession() {
    const sessionUser = getAuthenticatedSession();
    const authContainer = document.getElementById('auth-buttons');
    if (!authContainer) return;

    if (sessionUser) {
        const roleStr = String(sessionUser.role || localStorage.getItem('role') || '').toLowerCase();
        const emailStr = String(sessionUser.email || '').toLowerCase();
        const isAdmin = roleStr === 'admin' || emailStr === 'admin@litera.app';
        const targetDashboard = isAdmin ? '../Dashboard Admin/index.html' : '../Dashboard Pengguna/index.html';
        const labelText = isAdmin ? 'Dashboard Admin' : '🛒 Keranjang & Akun';

        authContainer.innerHTML = `
            <a href="${targetDashboard}" class="px-3 py-2 text-sm font-medium text-gray-700 hover:text-primary">
                ${labelText}
            </a>
            <button onclick="logout()" class="px-4 py-2 text-sm font-medium text-red-600 bg-red-50 rounded-lg hover:bg-red-100">
                Keluar
            </button>
        `;
    }
}

// ==========================================
// 2. LOAD KATALOG DARI BACKEND / SUPABASE
// ==========================================
async function fetchLandingCatalog() {
    const grid = document.getElementById('landing-catalog-grid');
    if (!grid) return;

    let books = [];

    try {
        const response = await fetch('/api/books');
        if (response.ok) {
            const data = await response.json();
            books = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
        }
    } catch (_) {}

    // Fallback ke Supabase REST API jika /api/books tidak tersedia
    if (!books || books.length === 0) {
        try {
            const sbRes = await fetch(`${LITERA_SUPABASE_URL}/rest/v1/books?select=*`, {
                headers: {
                    'apikey': LITERA_SUPABASE_KEY,
                    'Authorization': `Bearer ${LITERA_SUPABASE_KEY}`
                },
                cache: 'no-store'
            });
            if (sbRes.ok) {
                const sbData = await sbRes.json();
                if (Array.isArray(sbData)) books = sbData;
            }
        } catch (_) {}
    }

    // Fallback terakhir ke cache localStorage yang disinkronkan dari Dashboard Admin
    if (!books || books.length === 0) {
        try {
            const cached = JSON.parse(localStorage.getItem('litera_catalog_books') || localStorage.getItem('litera_books_cache') || '[]');
            if (Array.isArray(cached)) books = cached;
        } catch (_) {}
    }

    // Filter hanya buku yang berstatus SIAP / stok > 0
    const availableBooks = (Array.isArray(books) ? books : []).filter(book => {
        if (!book || !book.title) return false;
        const statusText = String(book.Status ?? book.status ?? '').trim().toUpperCase();
        const stockVal = Number(book.Stok ?? book.stok ?? book.stock ?? 1);
        if (['HABIS TERJUAL', 'SOLD OUT', 'SOLDOUT', 'HABIS', 'KOSONG'].includes(statusText)) return false;
        return stockVal > 0;
    });

    grid.innerHTML = '';

    if (availableBooks.length === 0) {
        grid.innerHTML = `<div class="col-span-full text-center text-gray-400 py-8">Belum ada buku yang tersedia.</div>`;
        return;
    }

    const featuredBooks = availableBooks.slice(0, 8);

    featuredBooks.forEach(book => {
        const formattedPrice = new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            maximumFractionDigits: 0
        }).format(book.price || 0);

        const coverSrc = book.img || book.cover_image || book.cover_url || book.image_url || '../foto/logo.jpeg';

        const card = document.createElement('div');
        card.className = "bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition flex flex-col justify-between";
        card.innerHTML = `
            <div>
                <div class="h-48 bg-gray-100 relative overflow-hidden">
                    <img src="${coverSrc}" alt="${book.title}" onerror="this.src='../foto/logo.jpeg'" class="w-full h-full object-cover">
                    <span class="absolute top-2 right-2 bg-white/90 backdrop-blur-sm text-xs font-semibold px-2 py-1 rounded text-gray-700">
                        ${book.category || 'Kuliah'}
                    </span>
                </div>
                <div class="p-4">
                    <h3 class="font-bold text-gray-800 text-sm md:text-base line-clamp-1 mb-1" title="${book.title}">${book.title}</h3>
                    <p class="text-xs text-gray-500 mb-2">${book.author || 'Penulis Tidak Diketahui'}</p>
                    <p class="text-base font-extrabold text-primary mb-3">${formattedPrice}</p>
                </div>
            </div>
            <div class="p-4 pt-0 grid grid-cols-2 gap-2">
                <button onclick="requireLogin('add-to-cart')" class="w-full py-2 bg-blue-50 text-primary text-xs font-semibold rounded-lg hover:bg-blue-100 transition">
                    + Keranjang
                </button>
                <button onclick="requireLogin('buy-now')" class="w-full py-2 bg-primary text-white text-xs font-semibold rounded-lg hover:bg-blue-700 transition">
                    Beli
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

// ==========================================
// 3. KONTROL MODAL AUTENTIKASI GUEST
// ==========================================
function requireLogin(actionType) {
    const sessionUser = getAuthenticatedSession();

    // Jika user atau admin sudah login, langsung izinkan transaksi / navigasi
    if (sessionUser) {
        const isAdmin = String(sessionUser.role || '').toLowerCase() === 'admin' ||
            String(sessionUser.email || '').toLowerCase() === 'admin@litera.app';
        if (actionType === 'titip-buku') {
            window.location.href = isAdmin ? '../Dashboard Admin/index.html' : '../Dashboard Pengguna/index.html';
        }
        return;
    }

    // Jika Guest, tampilkan Pop-Up Modal Login
    const modal = document.getElementById('login-modal');
    const msg = document.getElementById('modal-message');
    if (!modal || !msg) {
        window.location.href = '../login/index.html';
        return;
    }

    if (actionType === 'titip-buku') {
        msg.textContent = "Silakan masuk ke akun Anda terlebih dahulu untuk mendaftarkan dan menjual buku bekas Anda.";
    } else {
        msg.textContent = "Anda perlu masuk ke akun LITERA untuk menambahkan buku ke keranjang atau melakukan pembelian.";
    }

    modal.classList.remove('hidden');
}

function closeLoginModal() {
    const modal = document.getElementById('login-modal');
    if (modal) modal.classList.add('hidden');
}

function logout() {
    ['user', 'litera_user', 'currentUser', 'litera_current_user', 'token', 'role', 'nama', 'email', 'isLoggedIn', 'litera_is_logged_in'].forEach(k => {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
    });
    window.location.href = '../login/index.html';
}