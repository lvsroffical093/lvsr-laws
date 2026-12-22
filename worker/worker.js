/**
 * LVSR-Помощник (@LVSRhelper_bot) — версия для Cloudflare Workers.
 * Работает круглосуточно, компьютер не нужен.
 *
 * Telegram сам присылает сюда каждое новое сообщение (вебхук).
 * Токен бота НЕ хранится в коде: он лежит в настройках Worker'а
 * как секрет с именем BOT_TOKEN.
 *
 * Что умеет (то же, что bot.py):
 *  - /info в группах и в личке, /start только в личке — картинка ЛВСР + кнопка «Открыть меню»;
 *  - первый комментарий под каждым новым постом канала;
 *  - не отвечает на сообщения старше 2 минут.
 */

const BOT_USERNAME = "LVSRhelper_bot";
const WEBAPP_URL = "https://lvsroffical093.github.io/lvsr-laws/";
const PHOTO_URL = WEBAPP_URL + "flag.jpg"; // та же картинка, что laws.jpg
const MAX_AGE = 120; // секунд: сообщения старше этого игнорируем

const WELCOME =
  "<b>Вы открыли информационное табло Латвийской Виртуальной Социалистической Республики.</b>\n\n" +
  "Нажмите ниже, чтобы открыть меню с выбором двух разделов: Законы и Конституция.";

const GREETING =
  "Доброго времени, товарищ! С вами говорит Пионерка «Латвийская ВСР», " +
  "и я появилась, чтобы помочь вам. Напишите /info, чтобы получить информацию.\n\n" +
  "Если не можете зайти сразу, значит, ваша заявка ожидает рассмотрения " +
  "Администрацией чата «Гражданский чат ЛВСР» 😄";

export default {
  async fetch(request, env, ctx) {
    if (!env.BOT_TOKEN) return new Response("BOT_TOKEN не задан в настройках Worker'а", { status: 500 });
    if (request.method !== "POST") return new Response("LVSR bot работает ✅");

    // Пускаем только запросы от Telegram: он присылает секретную строку,
    // которую мы задали при подключении вебхука (она вычисляется из токена).
    const expected = await webhookSecret(env.BOT_TOKEN);
    if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== expected) {
      return new Response("forbidden", { status: 403 });
    }

    const update = await request.json();
    // Отвечаем Telegram сразу, а сообщение отправляем в фоне.
    ctx.waitUntil(handle(update, env.BOT_TOKEN).catch(e => console.log("Ошибка при ответе:", e.stack || e)));
    return new Response("ok");
  },
};

// Секрет вебхука = кусок хэша от токена. Его же считает setup_webhook.py,
// поэтому отдельный пароль никому вводить не нужно.
async function webhookSecret(token) {
  const data = new TextEncoder().encode("lvsr-webhook:" + token);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

async function call(token, method, params) {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const result = await resp.json();
  if (!result.ok) throw new Error(`${method}: ${result.description}`);
  return result.result;
}

const tooOld = msg => Date.now() / 1000 - (msg.date || 0) > MAX_AGE;
const where = msg => msg.chat.title || "личка";

async function handle(update, token) {
  const msg = update.message;
  if (!msg) return;

  // Новый пост канала автоматически попадает в группу обсуждения —
  // отвечаем на него, и наш ответ становится первым комментарием.
  if (msg.is_automatic_forward) {
    if (tooOld(msg)) return console.log("Пропущен старый пост канала");
    await call(token, "sendMessage", {
      chat_id: msg.chat.id,
      text: GREETING,
      reply_parameters: { message_id: msg.message_id },
    });
    return console.log(`Первый комментарий под постом в чате ${where(msg)}`);
  }

  if (!msg.text) return;
  const first = msg.text.split(/\s+/)[0].toLowerCase();
  const [command, mention] = first.split("@");
  if (mention && mention !== BOT_USERNAME.toLowerCase()) return; // команда другому боту

  const isPrivate = msg.chat.type === "private";
  // Отвечаем только на /info. /start — лишь в личке (кнопка «Начать» при первом заходе).
  if (!(command === "/info" || (command === "/start" && isPrivate))) return;
  if (tooOld(msg)) return console.log(`Пропущена старая команда ${command} в чате ${where(msg)}`);

  console.log(`Ответ на ${command} в чате ${where(msg)}`);
  const button = isPrivate
    ? { text: "📂 Открыть меню", web_app: { url: WEBAPP_URL } }
    // В группах кнопка web_app запрещена — даём прямую ссылку на Mini App.
    : { text: "📂 Открыть меню", url: `https://t.me/${BOT_USERNAME}?startapp` };
  const params = {
    chat_id: msg.chat.id,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[button]] },
  };
  try {
    await call(token, "sendPhoto", { ...params, photo: PHOTO_URL, caption: WELCOME });
  } catch (e) {
    console.log("Картинка не отправилась, шлю просто текст:", e.message);
    await call(token, "sendMessage", { ...params, text: WELCOME });
  }
}
