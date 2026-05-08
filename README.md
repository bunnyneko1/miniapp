# 分账 — Telegram Mini App

公会账本工具,作为 Telegram Mini App 运行。数据存在 Telegram WebView 的 localStorage 里,只有自己看得到。

## 一、本地打包(在你的电脑上)

需要先装 Node.js (版本 18 或更高):https://nodejs.org/

打开终端,进入这个项目文件夹:

```bash
cd ledger-miniapp

# 装依赖 (第一次需要,之后不用再跑)
npm install

# 打包
npm run build
```

打包成功后会生成一个 `dist/` 文件夹,里面就是要上传到服务器的所有静态文件。

## 二、上传到你的服务器

把 `dist/` 文件夹里的**所有文件**(`index.html`、`assets/` 文件夹等)上传到你服务器的某个目录,比如:

```
https://你的域名.com/ledger/
```

**两个硬性要求:**

1. **必须是 HTTPS** — Telegram 强制要求,HTTP 用不了
2. **不能有 `X-Frame-Options: DENY`** — 因为 Telegram 是用 iframe 加载的。如果你用 nginx,在 location 里加上:
   ```
   add_header X-Frame-Options "ALLOWALL";
   ```
   或者直接不设置这个 header。

打开浏览器访问 `https://你的域名.com/ledger/` 应该能看到账本界面。

## 三、绑定到你的 Bot

打开 Telegram,跟 [@BotFather](https://t.me/BotFather) 对话,选你已经创建的 bot:

### 方法 A:从菜单按钮打开(推荐)

```
/setmenubutton
```
- 选你的 bot
- 输入按钮文字,比如 `分账`
- 输入 URL: `https://你的域名.com/ledger/`

之后用户点开 bot 聊天界面,旁边输入框左下角会有「分账」按钮,点了就打开 Mini App。

### 方法 B:从命令打开

```
/newapp
```
- 选你的 bot
- 给 app 起个名字、简短描述、图标(512x512 png)
- 输入 URL: `https://你的域名.com/ledger/`
- 设置 short name(英文,比如 `ledger`)

之后可以发链接 `t.me/你的bot用户名/ledger` 直接打开。

## 四、测试

在 Telegram 里点开 bot,按上面设置的方式打开 Mini App。第一次加载可能要 1-2 秒。

**注意:Telegram 缓存非常激进**,你之后更新代码、重新部署后,可能要:
1. 在 Telegram 里关掉 Mini App
2. 完全退出 Telegram 进程(iOS 双击 Home / Android 划掉)
3. 重开

如果改动很大,也可以在 BotFather 用 `/myapps` 重新设置一次 URL(加个 `?v=2` 之类的参数强制刷新)。

## 五、改动后重新部署

每次改了代码后:
```bash
npm run build
```
然后把 `dist/` 重新上传到服务器(覆盖旧文件)。

## 六、本地预览(开发用)

想边改边看效果,跑:
```bash
npm run dev
```
浏览器打开 `http://localhost:5173`。这是普通网页模式,Telegram 特有的功能(返回按钮、震动反馈)不会有,但其他功能都能测试。

## 数据存哪里?

- 所有账本数据存在 `localStorage` 里,key 是 `fenzhang_ledger_v2`
- 数据只在你打开 Mini App 的那个设备上,**手机和电脑 Telegram 是分开的**
- 卸载 Telegram 或清除应用数据会丢失账本
- 如果以后想要跨设备同步,可以改用 Telegram 的 `CloudStorage` API,但要拆分数据(单个 key 上限 4096 字符)

## 文件清单

```
ledger-miniapp/
├── package.json          # 依赖声明
├── vite.config.js        # 打包配置
├── index.html            # HTML 入口
├── src/
│   ├── main.jsx          # JS 入口 + Telegram SDK 初始化
│   └── App.jsx           # 主应用代码
└── README.md             # 这份说明
```
