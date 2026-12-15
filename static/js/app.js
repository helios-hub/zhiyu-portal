(function () {
  const KEY_POSTS = 'portal.posts';
  const KEY_USERS = 'portal.users';
  const KEY_SESSION = 'portal.session';
  const KEY_CATALOG_VERSION = 'portal.catalog.version';
  const KEY_CATALOG_VIEWS = 'portal.catalog.views';
  const CATALOG_VERSION = '2026-12-publishers-21';
  const SITE = '智遇灵搭（重庆）科技有限公司';
  const DEMO = { name: 'demo', pw: 'demo12345' };
  const LEGACY_DEMO_POSTS = [
    { cat: 'web', title: '企业官网建设,含小程序联动', content: '提供企业官网定制与小程序联动开发,一站式交付。你可以在会员中心编辑或删除它。' },
    { cat: 'ad', title: '社区广告位招商', content: '社区电梯、门禁、灯箱广告位招商,点位可选。你可以在会员中心编辑或删除它。' },
    { cat: 'it', title: '中小企业IT运维外包', content: '提供远程与上门运维、资产盘点等IT外包服务。你可以在会员中心编辑或删除它。' }
  ];

  const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } };
  const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

  const cats = () => window.SEED.categories;
  const catOf = (id) => cats().find((category) => category.id === id);
  const publishers = () => window.SEED.publishers;
  const publisherOf = (post) => publishers().find((publisher) => publisher.id === post.publisherId);
  const isCatalogPost = (post) => post?.source === 'catalog';
  const sortPosts = (items) => items.slice().sort((a, b) => b.id - a.id);

  const isLegacyDemoPost = (post) => post?.author === DEMO.name && LEGACY_DEMO_POSTS.some((legacy) =>
    post.cat === legacy.cat && post.title === legacy.title && post.content === legacy.content
  );

  function migrateLocalPosts() {
    if (localStorage.getItem(KEY_CATALOG_VERSION) === CATALOG_VERSION) return;

    const legacy = load(KEY_POSTS, []);
    const retained = Array.isArray(legacy) ? legacy.filter((post) => {
      const id = Number(post?.id);
      if (Number.isInteger(id) && id >= 1 && id <= 16) return false;
      return !isLegacyDemoPost(post);
    }) : [];

    save(KEY_POSTS, retained);
    localStorage.setItem(KEY_CATALOG_VERSION, CATALOG_VERSION);
  }

  function localPosts() {
    migrateLocalPosts();
    const stored = load(KEY_POSTS, []);
    return Array.isArray(stored) ? stored : [];
  }

  function catalogViews() {
    const stored = load(KEY_CATALOG_VIEWS, {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  }

  function catalogPosts() {
    const views = catalogViews();
    return sortPosts(window.SEED.posts.map((post) => {
      const publisher = publisherOf(post);
      return {
        ...post,
        author: publisher?.name || '',
        phone: publisher?.phone || '',
        views: post.views + (Number(views[post.id]) || 0)
      };
    }));
  }

  const posts = () => sortPosts([...catalogPosts(), ...localPosts()]);
  const catalogSummary = () => ({ posts: catalogPosts().length, categories: cats().length, publishers: publishers().length });

  function canManagePost(post, user = me()) {
    return Boolean(user && !isCatalogPost(post) && post.author === user.name && localPosts().some((item) => item.id === post.id));
  }

  function addPost(post) {
    const local = localPosts();
    const id = local.reduce((max, item) => Math.max(max, Number(item.id) > 0 ? Number(item.id) : 0), 0) + 1;
    local.push({ ...post, id, source: 'member', views: 0, date: new Date().toISOString().slice(0, 10) });
    save(KEY_POSTS, local);
    return id;
  }

  function removePost(id) {
    const local = localPosts();
    const target = local.find((post) => post.id === id);
    if (!canManagePost(target)) return false;
    save(KEY_POSTS, local.filter((post) => post.id !== id));
    return true;
  }

  function updatePost(id, fields) {
    const local = localPosts();
    const target = local.find((post) => post.id === id);
    if (!canManagePost(target)) throw new Error('无权编辑这条信息');
    save(KEY_POSTS, local.map((post) => post.id === id ? { ...post, ...fields } : post));
  }

  function bumpViews(id) {
    const catalog = catalogPosts().find((post) => post.id === id);
    if (catalog) {
      const views = catalogViews();
      views[id] = (Number(views[id]) || 0) + 1;
      save(KEY_CATALOG_VIEWS, views);
      return;
    }

    const local = localPosts();
    if (local.some((post) => post.id === id)) {
      save(KEY_POSTS, local.map((post) => post.id === id ? { ...post, views: post.views + 1 } : post));
    }
  }

  const postsBy = (author) => sortPosts(localPosts().filter((post) => post.author === author));

  const hex = (buffer) => Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const hash = async (password, salt) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + password)));
  const me = () => load(KEY_SESSION, null);

  async function register(name, password) {
    if (!/^[A-Za-z0-9_一-龥]{3,20}$/.test(name)) throw new Error('用户名需为3-20位字母、数字、下划线或汉字');
    if (password.length < 8) throw new Error('密码至少8位');
    if (name === DEMO.name) throw new Error('该用户名为演示账号保留');
    const users = load(KEY_USERS, []);
    if (users.some((user) => user.name === name)) throw new Error('用户名已被占用');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    users.push({ name, salt, hash: await hash(password, salt) });
    save(KEY_USERS, users);
    save(KEY_SESSION, { name });
  }

  async function login(name, password) {
    const user = load(KEY_USERS, []).find((item) => item.name === name);
    if (!user || user.hash !== (await hash(password, user.salt))) throw new Error('用户名或密码错误');
    save(KEY_SESSION, { name });
  }

  const logout = () => localStorage.removeItem(KEY_SESSION);

  async function demoLogin() {
    const users = load(KEY_USERS, []);
    if (!users.some((user) => user.name === DEMO.name)) {
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      users.push({ name: DEMO.name, salt, hash: await hash(DEMO.pw, salt) });
      save(KEY_USERS, users);
    }
    save(KEY_SESSION, { name: DEMO.name });
  }

  async function changePassword(oldPassword, newPassword) {
    const user = me();
    if (!user) throw new Error('请先登录');
    if (user.name === DEMO.name) throw new Error('演示账号不能修改密码');
    if (newPassword.length < 8) throw new Error('新密码至少8位');
    const users = load(KEY_USERS, []);
    const record = users.find((item) => item.name === user.name);
    if (!record || record.hash !== (await hash(oldPassword, record.salt))) throw new Error('当前密码不正确');
    record.salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    record.hash = await hash(newPassword, record.salt);
    save(KEY_USERS, users);
  }

  const safeNext = (next) => (/^[a-z]+\.html(\?[\w=&%.-]*)?$/i.test(next || '') ? next : 'member.html');

  function card(post) {
    const category = catOf(post.cat);
    return `<a class="card" href="detail.html?id=${post.id}">
      <div class="thumb" style="background:${category.color}" aria-hidden="true">${esc(category.icon)}</div>
      <div class="body"><div class="title">${esc(post.title)}</div>
      <div class="meta"><span class="tag">${esc(category.name)}</span><span>${esc(post.date.slice(5))}</span></div></div></a>`;
  }

  function layout(active) {
    const user = me();
    const nav = [['index.html', '网站首页', 'home']]
      .concat(cats().map((category) => [`list.html?cat=${category.id}`, category.name, category.id]))
      .concat([['charge.html', '收费说明', 'charge']])
      .map(([href, label, key]) => `<li><a href="${href}" class="${key === active ? 'active' : ''}">${esc(label)}</a></li>`).join('');
    document.getElementById('site-header').innerHTML = `
      <div class="topbar"><div class="wrap"><span></span>
        <span>${user ? `你好,${esc(user.name)}<a href="#" id="logout">退出</a>` : '<a href="login.html">登录</a><a href="register.html">注册</a>'}</span></div></div>
      <div class="header"><div class="wrap">
        <a class="logo" href="index.html">${SITE}<small>本地生活信息发布</small></a>
        <div class="header-actions"><a class="btn" href="${user ? 'member.html' : 'login.html?next=member.html'}">会员中心</a><a class="btn btn-primary" href="post.html">发布信息</a></div>
      </div></div>
      <nav class="nav" aria-label="主导航"><div class="wrap"><ul>${nav}</ul></div></nav>`;
    document.getElementById('site-footer').innerHTML = `
      <div class="footer"><div class="wrap">
        <div>${cats().map((category) => `<a href="list.html?cat=${category.id}">${esc(category.name)}</a>`).join('')}<a href="charge.html">收费说明</a></div>
        <p>© ${new Date().getFullYear()} ${SITE} 版权所有</p>
        <p><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">渝ICP备2026019832号-2</a></p>
        <p>公司地址：重庆市两江新区大竹林街道卉竹路2号7幢9层9050</p>
        <p>联系方式：13164569379</p>
      </div></div>`;
    const logoutButton = document.getElementById('logout');
    if (logoutButton) logoutButton.addEventListener('click', (event) => { event.preventDefault(); logout(); location.reload(); });
  }

  window.App = {
    esc, cats, catOf, publishers, publisherOf, isCatalogPost, canManagePost,
    catalogPosts, catalogSummary, posts, postsBy, addPost, updatePost, removePost,
    bumpViews, register, login, demoLogin, changePassword, me, safeNext, card, layout, SITE, DEMO
  };
})();
