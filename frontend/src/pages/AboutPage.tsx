import { Link, useNavigate } from 'react-router-dom';

import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { UITemplateSwitcher } from '../components/UITemplateSwitcher';
import { type Locale, useI18n } from '../lib/i18n';
import { useUiTemplate } from '../lib/uiTemplate';

type AboutCopy = {
  heroTitle: string;
  heroSubtitle: string;
  goalTitle: string;
  goalBody: string;
  differenceTitle: string;
  differenceItems: string[];
  howTitle: string;
  howSteps: string[];
  storageTitle: string;
  storageItems: string[];
  rolesTitle: string;
  roleItems: string[];
  freeTitle: string;
  freeBody: string;
  supportTitle: string;
  supportPrefix: string;
};

const ABOUT_COPY_BY_LOCALE: Record<Locale, AboutCopy> = {
  en: {
    heroTitle: 'About whenwemeet.io',
    heroSubtitle: 'Visual scheduling for one-time and recurring plans. Built for speed, clarity, and low friction.',
    goalTitle: 'Goal and audience',
    goalBody:
      'whenwemeet.io helps people quickly find a time that works, in one timezone or across many. It is designed for easy, positive scheduling with a shared visual view.',
    differenceTitle: 'Why it feels simpler',
    differenceItems: [
      'Participants can vote in one tap without sign-up.',
      'Timezone conversion is automatic and precise.',
      'Heatmap color intensity makes the best slots obvious.'
    ],
    howTitle: 'How it works',
    howSteps: [
      'Organizer creates an event and marks proposed start times.',
      'One link is shared with participants.',
      'Participants choose timezone and vote by tapping or dragging slots.',
      'Live heatmap and counts show where overlap is strongest.',
      'Organizer can optionally lock a final slot, or decide outside the page.'
    ],
    storageTitle: 'Storage and persistence',
    storageItems: [
      'Event data and votes are stored server-side, so the same link works across browsers and devices.',
      'All availability is stored in UTC and converted only for display.',
      'Organizer and participant edit tokens are stored locally in the browser for quick return edits.',
      'Events are long-lived and include last-access tracking for maintenance.'
    ],
    rolesTitle: 'Organizer vs participant',
    roleItems: [
      'Organizer: sharing tools, optional lock action, and vote details.',
      'Participant: focused voting view with minimal controls.'
    ],
    freeTitle: 'Free forever',
    freeBody: 'whenwemeet.io is free forever.',
    supportTitle: 'Support and contact',
    supportPrefix: 'Questions, feedback, or partnership inquiries:'
  },
  uk: {
    heroTitle: 'Про whenwemeet.io',
    heroSubtitle: 'Знайдіть спільний час без зайвих кроків — для одноразових зустрічей і регулярних подій.',
    goalTitle: 'Мета та аудиторія',
    goalBody:
      'whenwemeet.io допомагає людям швидко знайти зручний час в одному або кількох часових поясах. Сервіс створений для простого й приємного планування зі спільним візуальним переглядом.',
    differenceTitle: 'Чому це простіше',
    differenceItems: [
      'Учасники голосують в один дотик без реєстрації.',
      'Конвертація часових поясів автоматична і точна.',
      'Інтенсивність кольору теплокарти одразу показує найкращі слоти.'
    ],
    howTitle: 'Як це працює',
    howSteps: [
      'Організатор створює подію і позначає запропоновані часи старту.',
      'Одне посилання надсилається учасникам.',
      'Учасники обирають часовий пояс і голосують натисканням або протягуванням по слотах.',
      'Жива теплокарта та лічильники показують найкращий перетин доступності.',
      'Організатор може зафіксувати фінальний слот або вирішити поза сторінкою.'
    ],
    storageTitle: 'Зберігання і постійність',
    storageItems: [
      'Події та голоси зберігаються на сервері, тому те саме посилання працює між браузерами і пристроями.',
      'Уся доступність зберігається в UTC і конвертується лише для відображення.',
      'Токени редагування організатора й учасника зберігаються локально в браузері для швидкого повернення.',
      'Події довготривалі та мають мітку останнього доступу для обслуговування.'
    ],
    rolesTitle: 'Організатор та учасник',
    roleItems: [
      'Організатор: інструменти поширення, опціональна фіксація часу, деталізація голосів.',
      'Учасник: сфокусований режим голосування з мінімумом керування.'
    ],
    freeTitle: 'Безкоштовно назавжди',
    freeBody: 'whenwemeet.io безкоштовний назавжди.',
    supportTitle: 'Підтримка та контакт',
    supportPrefix: 'Питання, відгуки чи пропозиції співпраці:'
  },
  es: {
    heroTitle: 'Acerca de whenwemeet.io',
    heroSubtitle: 'Planificación visual para eventos únicos y recurrentes. Rápida, clara y sin fricción.',
    goalTitle: 'Objetivo y audiencia',
    goalBody:
      'whenwemeet.io ayuda a las personas a encontrar rápidamente un horario que funcione, en un solo huso o entre varios. Está diseñado para una planificación sencilla y positiva con una vista visual compartida.',
    differenceTitle: 'Por qué se siente más simple',
    differenceItems: [
      'Los participantes votan con un toque, sin registro.',
      'La conversión de zonas horarias es automática y precisa.',
      'La intensidad del mapa de calor hace evidentes los mejores horarios.'
    ],
    howTitle: 'Cómo funciona',
    howSteps: [
      'El organizador crea un evento y marca horas de inicio propuestas.',
      'Se comparte un único enlace con los participantes.',
      'Los participantes eligen su zona horaria y votan tocando o arrastrando franjas.',
      'El mapa de calor en vivo y los conteos muestran dónde hay más coincidencia.',
      'El organizador puede bloquear un horario final de forma opcional o decidir fuera de la página.'
    ],
    storageTitle: 'Almacenamiento y persistencia',
    storageItems: [
      'Los eventos y votos se guardan en el servidor para que el mismo enlace funcione en distintos navegadores y dispositivos.',
      'Toda la disponibilidad se guarda en UTC y solo se convierte para mostrarla.',
      'Los tokens de edición del organizador y participante se guardan localmente en el navegador.',
      'Los eventos son de larga duración e incluyen seguimiento del último acceso.'
    ],
    rolesTitle: 'Organizador vs participante',
    roleItems: [
      'Organizador: herramientas para compartir, bloqueo opcional y detalle de votos.',
      'Participante: vista de votación enfocada con controles mínimos.'
    ],
    freeTitle: 'Gratis para siempre',
    freeBody: 'whenwemeet.io es gratis para siempre.',
    supportTitle: 'Soporte y contacto',
    supportPrefix: 'Preguntas, comentarios o propuestas de colaboración:'
  },
  hi: {
    heroTitle: 'whenwemeet.io के बारे में',
    heroSubtitle: 'एकल और आवर्ती योजनाओं के लिए विज़ुअल शेड्यूलिंग। तेज, स्पष्ट और कम रुकावट वाली।',
    goalTitle: 'उद्देश्य और उपयोगकर्ता',
    goalBody:
      'whenwemeet.io लोगों को एक या कई टाइमज़ोन में जल्दी से उपयुक्त समय खोजने में मदद करता है। यह साझा विज़ुअल दृश्य के साथ आसान और सकारात्मक शेड्यूलिंग के लिए बनाया गया है।',
    differenceTitle: 'यह आसान क्यों लगता है',
    differenceItems: [
      'प्रतिभागी बिना साइन-अप एक टैप में वोट कर सकते हैं।',
      'टाइमज़ोन रूपांतरण स्वचालित और सटीक है।',
      'हीटमैप की रंग-तीव्रता सबसे अच्छे स्लॉट तुरंत दिखाती है।'
    ],
    howTitle: 'यह कैसे काम करता है',
    howSteps: [
      'आयोजक इवेंट बनाता है और प्रस्तावित शुरूआती समय चिह्नित करता है।',
      'एक लिंक प्रतिभागियों के साथ साझा किया जाता है।',
      'प्रतिभागी टाइमज़ोन चुनकर स्लॉट पर टैप/ड्रैग करके वोट करते हैं।',
      'लाइव हीटमैप और काउंट दिखाते हैं कि ओवरलैप कहाँ सबसे अधिक है।',
      'आयोजक चाहें तो अंतिम स्लॉट लॉक कर सकता है, या पेज के बाहर निर्णय ले सकता है।'
    ],
    storageTitle: 'स्टोरेज और स्थायित्व',
    storageItems: [
      'इवेंट डेटा और वोट सर्वर पर संग्रहीत होते हैं, इसलिए वही लिंक अलग ब्राउज़र और डिवाइस पर काम करता है।',
      'सारी उपलब्धता UTC में संग्रहीत होती है और केवल डिस्प्ले के लिए परिवर्तित होती है।',
      'आयोजक और प्रतिभागी एडिट टोकन तेज़ वापसी के लिए ब्राउज़र में लोकली सेव होते हैं।',
      'इवेंट लंबे समय तक उपलब्ध रहते हैं और रखरखाव के लिए last-access ट्रैकिंग रखते हैं।'
    ],
    rolesTitle: 'आयोजक बनाम प्रतिभागी',
    roleItems: [
      'आयोजक: शेयरिंग टूल्स, वैकल्पिक लॉक, और वोट विवरण।',
      'प्रतिभागी: न्यूनतम नियंत्रण के साथ केंद्रित वोटिंग दृश्य।'
    ],
    freeTitle: 'हमेशा मुफ्त',
    freeBody: 'whenwemeet.io हमेशा मुफ्त है।',
    supportTitle: 'सहायता और संपर्क',
    supportPrefix: 'प्रश्न, प्रतिक्रिया या साझेदारी पूछताछ:'
  },
  fr: {
    heroTitle: 'À propos de whenwemeet.io',
    heroSubtitle: 'Planification visuelle pour des événements ponctuels et récurrents. Rapide, claire, sans friction.',
    goalTitle: 'Objectif et public',
    goalBody:
      'whenwemeet.io aide à trouver rapidement un créneau qui convient, dans un seul fuseau horaire ou entre plusieurs. Conçu pour une planification simple et agréable avec une vue visuelle partagée.',
    differenceTitle: 'Pourquoi c’est plus simple',
    differenceItems: [
      'Les participants votent en un geste, sans inscription.',
      'La conversion des fuseaux horaires est automatique et précise.',
      'L’intensité de la heatmap rend les meilleurs créneaux évidents.'
    ],
    howTitle: 'Fonctionnement',
    howSteps: [
      'L’organisateur crée un événement et marque des heures de départ proposées.',
      'Un seul lien est partagé avec les participants.',
      'Les participants choisissent leur fuseau horaire puis votent en touchant ou en glissant.',
      'La heatmap en direct et les compteurs montrent les meilleurs recouvrements.',
      'L’organisateur peut verrouiller un créneau final, ou décider en dehors de la page.'
    ],
    storageTitle: 'Stockage et persistance',
    storageItems: [
      'Les événements et les votes sont stockés côté serveur, donc le même lien fonctionne sur plusieurs navigateurs et appareils.',
      'Toute la disponibilité est stockée en UTC et convertie uniquement à l’affichage.',
      'Les jetons d’édition organisateur/participant sont stockés localement dans le navigateur.',
      'Les événements sont durables et incluent un suivi du dernier accès.'
    ],
    rolesTitle: 'Organisateur vs participant',
    roleItems: [
      'Organisateur : outils de partage, verrouillage optionnel, détails des votes.',
      'Participant : interface de vote simplifiée avec peu de contrôles.'
    ],
    freeTitle: 'Gratuit pour toujours',
    freeBody: 'whenwemeet.io est gratuit pour toujours.',
    supportTitle: 'Support et contact',
    supportPrefix: 'Questions, retours ou propositions de partenariat :'
  },
  pl: {
    heroTitle: 'O whenwemeet.io',
    heroSubtitle: 'Wizualne planowanie spotkań jednorazowych i cyklicznych. Szybko, jasno i bez zbędnych kroków.',
    goalTitle: 'Cel i odbiorcy',
    goalBody:
      'whenwemeet.io pomaga szybko znaleźć pasujący termin w jednej lub wielu strefach czasowych. Został zaprojektowany do prostego i wygodnego planowania ze wspólnym widokiem wizualnym.',
    differenceTitle: 'Dlaczego to jest prostsze',
    differenceItems: [
      'Uczestnicy głosują jednym kliknięciem, bez rejestracji.',
      'Konwersja stref czasowych jest automatyczna i dokładna.',
      'Intensywność kolorów heatmapy od razu pokazuje najlepsze terminy.'
    ],
    howTitle: 'Jak to działa',
    howSteps: [
      'Organizator tworzy wydarzenie i zaznacza proponowane godziny startu.',
      'Jeden link jest udostępniany uczestnikom.',
      'Uczestnicy wybierają strefę czasową i głosują przez kliknięcie lub przeciąganie slotów.',
      'Heatmapa na żywo i liczniki pokazują największe nakładanie się dostępności.',
      'Organizator może opcjonalnie zablokować finalny slot lub podjąć decyzję poza stroną.'
    ],
    storageTitle: 'Przechowywanie i trwałość',
    storageItems: [
      'Dane wydarzeń i głosy są zapisywane po stronie serwera, więc ten sam link działa na różnych przeglądarkach i urządzeniach.',
      'Cała dostępność jest zapisywana w UTC i konwertowana tylko do wyświetlania.',
      'Tokeny edycji organizatora i uczestnika są zapisywane lokalnie w przeglądarce.',
      'Wydarzenia są długowieczne i mają śledzenie ostatniego dostępu do utrzymania.'
    ],
    rolesTitle: 'Organizator vs uczestnik',
    roleItems: [
      'Organizator: narzędzia udostępniania, opcjonalna blokada i szczegóły głosów.',
      'Uczestnik: skupiony widok głosowania z minimalną liczbą kontrolek.'
    ],
    freeTitle: 'Zawsze za darmo',
    freeBody: 'whenwemeet.io jest darmowy na zawsze.',
    supportTitle: 'Wsparcie i kontakt',
    supportPrefix: 'Pytania, opinie lub zapytania o współpracę:'
  },
  de: {
    heroTitle: 'Über whenwemeet.io',
    heroSubtitle: 'Visuelle Terminfindung für einmalige und wiederkehrende Termine. Schnell, klar und ohne Reibung.',
    goalTitle: 'Zielgruppe und Zweck',
    goalBody:
      'whenwemeet.io hilft dabei, schnell eine passende Zeit zu finden, in einer Zeitzone oder über mehrere hinweg. Es ist für eine einfache, positive Planung mit einer gemeinsamen visuellen Ansicht gedacht.',
    differenceTitle: 'Warum es einfacher wirkt',
    differenceItems: [
      'Teilnehmer stimmen mit einem Tipp ab, ohne Registrierung.',
      'Zeitzonen-Umrechnung erfolgt automatisch und korrekt.',
      'Die Heatmap-Intensität zeigt die besten Zeiten sofort.'
    ],
    howTitle: 'So funktioniert es',
    howSteps: [
      'Der Organisator erstellt ein Event und markiert vorgeschlagene Startzeiten.',
      'Ein Link wird mit allen Teilnehmern geteilt.',
      'Teilnehmer wählen ihre Zeitzone und stimmen per Tippen oder Ziehen ab.',
      'Live-Heatmap und Zähler zeigen die stärkste Überschneidung.',
      'Der Organisator kann optional einen finalen Slot sperren oder außerhalb der Seite entscheiden.'
    ],
    storageTitle: 'Speicherung und Beständigkeit',
    storageItems: [
      'Events und Stimmen werden serverseitig gespeichert, damit derselbe Link auf verschiedenen Browsern und Geräten funktioniert.',
      'Alle Verfügbarkeiten werden in UTC gespeichert und nur zur Anzeige umgerechnet.',
      'Organisator- und Teilnehmer-Tokens werden lokal im Browser gespeichert.',
      'Events sind langlebig und enthalten einen Zeitstempel für den letzten Zugriff.'
    ],
    rolesTitle: 'Organisator vs Teilnehmer',
    roleItems: [
      'Organisator: Teilen-Tools, optionale Sperre, Abstimmungsdetails.',
      'Teilnehmer: fokussierte Abstimmungsansicht mit minimalen Bedienelementen.'
    ],
    freeTitle: 'Für immer kostenlos',
    freeBody: 'whenwemeet.io ist für immer kostenlos.',
    supportTitle: 'Support und Kontakt',
    supportPrefix: 'Fragen, Feedback oder Partnerschaftsanfragen:'
  },
  'pt-BR': {
    heroTitle: 'Sobre whenwemeet.io',
    heroSubtitle: 'Agendamento visual para eventos únicos e recorrentes. Rápido, claro e sem atrito.',
    goalTitle: 'Objetivo e público',
    goalBody:
      'O whenwemeet.io ajuda as pessoas a encontrar rapidamente um horário que funcione, em um fuso ou entre vários. Foi feito para um planejamento simples e positivo com uma visão visual compartilhada.',
    differenceTitle: 'Por que é mais simples',
    differenceItems: [
      'Participantes votam com um toque, sem cadastro.',
      'A conversão de fuso horário é automática e precisa.',
      'A intensidade da cor no mapa de calor destaca os melhores horários.'
    ],
    howTitle: 'Como funciona',
    howSteps: [
      'O organizador cria o evento e marca horários de início propostos.',
      'Um único link é compartilhado com os participantes.',
      'Participantes escolhem o fuso e votam tocando ou arrastando os slots.',
      'Mapa de calor ao vivo e contagens mostram onde há maior sobreposição.',
      'O organizador pode travar um horário final opcionalmente, ou decidir fora da página.'
    ],
    storageTitle: 'Armazenamento e persistência',
    storageItems: [
      'Eventos e votos são armazenados no servidor, então o mesmo link funciona em navegadores e dispositivos diferentes.',
      'Toda disponibilidade é armazenada em UTC e convertida apenas na exibição.',
      'Tokens de edição de organizador e participante ficam salvos localmente no navegador.',
      'Os eventos são duradouros e incluem rastreamento de último acesso.'
    ],
    rolesTitle: 'Organizador vs participante',
    roleItems: [
      'Organizador: ferramentas de compartilhamento, trava opcional e detalhes dos votos.',
      'Participante: visão de votação focada, com controles mínimos.'
    ],
    freeTitle: 'Grátis para sempre',
    freeBody: 'O whenwemeet.io é grátis para sempre.',
    supportTitle: 'Suporte e contato',
    supportPrefix: 'Dúvidas, feedback ou propostas de parceria:'
  },
  'zh-Hans': {
    heroTitle: '关于 whenwemeet.io',
    heroSubtitle: '面向一次性和周期性安排的可视化排期工具。快速、清晰、低门槛。',
    goalTitle: '目标与适用人群',
    goalBody:
      'whenwemeet.io 帮助大家快速找到合适时间，适用于同一时区或跨时区。它旨在提供简单、积极的排期体验，并配有共享的可视化视图。',
    differenceTitle: '为什么更简单',
    differenceItems: [
      '参与者一键投票，无需注册。',
      '时区换算自动且准确。',
      '热力图亮度可直接显示最佳时段。'
    ],
    howTitle: '工作方式',
    howSteps: [
      '组织者创建活动并标记建议开始时间。',
      '将同一个链接发给所有参与者。',
      '参与者选择时区后，点击或拖动时段完成投票。',
      '实时热力图与人数统计显示重叠度最高的时间。',
      '组织者可选锁定最终时段，也可在线下自行决定。'
    ],
    storageTitle: '存储与持久性',
    storageItems: [
      '活动与投票存储在服务端，因此同一链接可在不同浏览器和设备中使用。',
      '所有可用性数据以 UTC 存储，仅在展示时转换。',
      '组织者与参与者编辑令牌保存在本地浏览器，便于再次编辑。',
      '活动为长期链接，并记录最近访问时间用于维护。'
    ],
    rolesTitle: '组织者与参与者',
    roleItems: ['组织者：分享工具、可选锁定功能、投票详情。', '参与者：更聚焦的投票视图，操作更少。'],
    freeTitle: '永久免费',
    freeBody: 'whenwemeet.io 永久免费。',
    supportTitle: '支持与联系',
    supportPrefix: '问题、反馈或合作建议：'
  }
};

export function AboutPage() {
  const { locale, pick } = useI18n();
  const { template: uiTemplate } = useUiTemplate();
  const copy = ABOUT_COPY_BY_LOCALE[locale];
  const navigate = useNavigate();
  const isCompactTemplate = uiTemplate === 'compact';

  return (
    <main className={`min-h-screen bg-canvas font-body text-ink ${isCompactTemplate ? 'px-3 py-5 sm:px-4 sm:py-6' : 'px-4 py-6 sm:px-6 sm:py-8'}`}>
      <div className={`mx-auto max-w-4xl ${isCompactTemplate ? 'space-y-3' : 'space-y-4'}`}>
        <header className="hero-banner relative overflow-hidden rounded-3xl border p-4 sm:p-5">
          <div className="hero-glow-a pointer-events-none absolute -right-14 -top-16 h-52 w-52 rounded-full blur-2xl" />
          <div className="hero-glow-b pointer-events-none absolute -bottom-16 -left-20 h-56 w-56 rounded-full blur-2xl" />
          <div className="relative grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
            <div>
              <h1 className="font-display text-[29px] leading-[1.02] tracking-[-0.01em] text-ink sm:text-[34px]">{copy.heroTitle}</h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-700">{copy.heroSubtitle}</p>
            </div>
            <aside className="hero-aside rounded-2xl border bg-white p-2.5 backdrop-blur sm:min-w-[180px]">
              <p className="mb-1 text-[11px] font-semibold text-slate-700">{pick('Language', 'Мова')}</p>
              <LanguageSwitcher />
              <p className="mb-1 mt-2 text-[11px] font-semibold text-slate-700">{pick('Theme', 'Тема')}</p>
              <ThemeSwitcher />
              <p className="mb-1 mt-2 text-[11px] font-semibold text-slate-700">{pick('Layout', 'Макет')}</p>
              <UITemplateSwitcher />
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-xl border border-emerald-200 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                {pick('Back', 'Назад')}
              </button>
              <Link
                to="/"
                className="mt-2 inline-flex h-10 w-full items-center justify-center rounded-xl bg-accent px-3 text-sm font-semibold text-white"
              >
                {pick('Create event', 'Створити подію')}
              </Link>
            </aside>
          </div>
        </header>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
          <h2 className="font-semibold text-ink">{copy.goalTitle}</h2>
          <p className="mt-2 text-sm text-slate-700">{copy.goalBody}</p>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
          <h2 className="font-semibold text-ink">{copy.differenceTitle}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {copy.differenceItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
          <h2 className="font-semibold text-ink">{copy.howTitle}</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
            {copy.howSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
          <h2 className="font-semibold text-ink">{copy.freeTitle}</h2>
          <p className="mt-2 text-sm text-slate-700">{copy.freeBody}</p>
        </section>
      </div>
    </main>
  );
}
