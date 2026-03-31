import { Link } from 'react-router-dom';

import { FeedbackDialog } from '../components/FeedbackDialog';
import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { type Locale, useI18n } from '../lib/i18n';
import { SEO_PAGES } from '../lib/seoPages';
import { useState } from 'react';

const PRODUCT_COPY: Record<Locale, {
  badge: string;
  heroTitle: string;
  heroBody: string;
  heroPoints: [string, string, string];
  socialProof: string;
  simpleTitle: string;
  simpleBody: string;
  advancedTitle: string;
  advancedBody: string;
  proofTitle: string;
  proofCards: Array<{ title: string; body: string }>;
  whyTitle: string;
  whyItems: string[];
  compareTitle: string;
  compareItems: string[];
  useCasesTitle: string;
  useCases: string[];
  seoTitle: string;
  seoBody: string;
  createCta: string;
  compareCta: string;
  guideCta: string;
}> = {
  en: {
    badge: 'Product overview',
    heroTitle: 'Find the best time fast. Share one link. Finish cleanly.',
    heroBody:
      'whenwemeet.io is a visual scheduling board for groups. Voters open one link, vote in local time, and the organizer closes with a clear final answer.',
    heroPoints: ['No sign-up for voters', 'Local time by default', 'Simple mode first, advanced only when needed'],
    socialProof: 'Built for team syncs, study groups, dinners, interviews, and cross-timezone plans.',
    simpleTitle: 'Simple mode',
    simpleBody: 'Fast setup, clear grid, share immediately. The short path is the default path.',
    advancedTitle: 'Advanced mode',
    advancedBody: 'Custom URL, password, expiration, anonymous voting, and finer control when a poll needs more structure.',
    proofTitle: 'What the product does well',
    proofCards: [
      { title: 'Create in minutes', body: 'Pick days, paint times, share the link. No setup ceremony.' },
      { title: 'Vote in local time', body: 'Participants see the grid in their own timezone and can override only if they need to.' },
      { title: 'Close with a final answer', body: 'Organizers can choose the final slot, share the answer, and add it to calendar.' }
    ],
    whyTitle: 'Why groups use it',
    whyItems: [
      'Better than chat threads: one shared visual source of truth.',
      'Better than spreadsheets: mobile-friendly, faster, and timezone-safe.',
      'Better than generic booking tools for ad hoc groups: no accounts for voters and less friction.'
    ],
    compareTitle: 'Where it wins',
    compareItems: [
      'When2meet-style visual grid, but clearer organizer follow-through.',
      'Strong final answer flow instead of leaving the group to decide in chat.',
      'Simple path stays short while advanced controls stay out of the way.'
    ],
    useCasesTitle: 'Use it for',
    useCases: ['Team sync', 'Study group', 'Dinner plan', 'Interview loop', 'Volunteer planning', 'Remote group scheduling'],
    seoTitle: 'Explore guides and alternatives',
    seoBody: 'Read the timezone guide, availability poll guide, and product comparisons to see where whenwemeet.io fits best.',
    createCta: 'Create a poll',
    compareCta: 'Compare with When2meet',
    guideCta: 'Read timezone guide'
  },
  uk: {
    badge: 'Огляд продукту',
    heroTitle: 'Знайдіть найкращий час швидко. Поділіться одним посиланням. Завершіть без хаосу.',
    heroBody:
      'whenwemeet.io — це візуальна дошка планування для груп. Учасники відкривають одне посилання, голосують у своєму місцевому часі, а організатор завершує все чіткою фінальною відповіддю.',
    heroPoints: ['Без реєстрації для учасників', 'Локальний час за замовчуванням', 'Спочатку простий режим, розширений лише коли треба'],
    socialProof: 'Підходить для командних синків, навчальних груп, вечерь, інтерв’ю та планів між часовими поясами.',
    simpleTitle: 'Простий режим',
    simpleBody: 'Швидке створення, зрозуміла сітка, одразу можна ділитися. Короткий шлях — це шлях за замовчуванням.',
    advancedTitle: 'Розширений режим',
    advancedBody: 'Власний URL, пароль, термін дії, анонімне голосування та тонші налаштування, коли події потрібна додаткова структура.',
    proofTitle: 'У чому продукт сильний',
    proofCards: [
      { title: 'Створення за хвилини', body: 'Оберіть дні, позначте часи, поділіться посиланням. Без зайвої церемонії.' },
      { title: 'Голосування у локальному часі', body: 'Учасники бачать сітку у своєму часовому поясі й можуть змінити його лише за потреби.' },
      { title: 'Чиста фінальна відповідь', body: 'Організатор обирає фінальний слот, ділиться результатом і додає його в календар.' }
    ],
    whyTitle: 'Чому цим користуються групи',
    whyItems: [
      'Краще за чат: одне спільне візуальне джерело правди.',
      'Краще за таблиці: мобільніше, швидше й без плутанини з часовими поясами.',
      'Краще за звичайні booking-інструменти для випадкових груп: без акаунтів для учасників і менше тертя.'
    ],
    compareTitle: 'Де сервіс перемагає',
    compareItems: [
      'Візуальна сітка у стилі When2meet, але з кращим завершенням для організатора.',
      'Сильний фінальний потік замість рішення в чаті після голосування.',
      'Простий шлях залишається коротким, а розширені керування не заважають.'
    ],
    useCasesTitle: 'Використовуйте для',
    useCases: ['Командний синк', 'Навчальна група', 'План вечері', 'Цикл інтерв’ю', 'Волонтерське планування', 'Віддалене групове планування'],
    seoTitle: 'Дослідіть гіди та альтернативи',
    seoBody: 'Перегляньте гід по часових поясах, гід по availability poll і порівняння продуктів, щоб зрозуміти, де whenwemeet.io працює найкраще.',
    createCta: 'Створити опитування',
    compareCta: 'Порівняти з When2meet',
    guideCta: 'Читати гід по часових поясах'
  },
  es: {
    badge: 'Resumen del producto',
    heroTitle: 'Encuentra el mejor horario rápido. Comparte un enlace. Cierra con claridad.',
    heroBody:
      'whenwemeet.io es un tablero visual para coordinar grupos. Los participantes abren un enlace, votan en su hora local y el organizador cierra con una respuesta final clara.',
    heroPoints: ['Sin registro para participantes', 'Hora local por defecto', 'Modo simple primero, avanzado solo cuando hace falta'],
    socialProof: 'Funciona para reuniones de equipo, grupos de estudio, cenas, entrevistas y planes entre zonas horarias.',
    simpleTitle: 'Modo simple',
    simpleBody: 'Configuración rápida, cuadrícula clara y enlace listo para compartir. El camino corto es el predeterminado.',
    advancedTitle: 'Modo avanzado',
    advancedBody: 'URL personalizada, contraseña, expiración, voto anónimo y más control cuando la encuesta necesita estructura extra.',
    proofTitle: 'Lo que hace bien el producto',
    proofCards: [
      { title: 'Crear en minutos', body: 'Elige días, pinta horarios y comparte el enlace. Sin pasos de más.' },
      { title: 'Votar en hora local', body: 'Los participantes ven la cuadrícula en su zona horaria y solo la cambian si lo necesitan.' },
      { title: 'Cerrar con respuesta final', body: 'El organizador elige el horario final, comparte la respuesta y la añade al calendario.' }
    ],
    whyTitle: 'Por qué lo usan los grupos',
    whyItems: [
      'Mejor que los hilos de chat: una única fuente visual compartida.',
      'Mejor que una hoja de cálculo: funciona mejor en móvil, es más rápido y evita errores de zona horaria.',
      'Mejor que las herramientas genéricas de reservas para grupos informales: sin cuentas para votar y con menos fricción.'
    ],
    compareTitle: 'Dónde gana',
    compareItems: [
      'Cuadrícula visual tipo When2meet, pero con mejor cierre para el organizador.',
      'Buen flujo de respuesta final en lugar de dejar la decisión para el chat.',
      'El camino simple sigue siendo corto y los controles avanzados no estorban.'
    ],
    useCasesTitle: 'Úsalo para',
    useCases: ['Reunión de equipo', 'Grupo de estudio', 'Cena', 'Ronda de entrevistas', 'Planificación de voluntarios', 'Coordinación remota'],
    seoTitle: 'Explora guías y alternativas',
    seoBody: 'Lee la guía de zonas horarias, la guía de encuestas de disponibilidad y las comparativas para ver dónde encaja mejor whenwemeet.io.',
    createCta: 'Crear encuesta',
    compareCta: 'Comparar con When2meet',
    guideCta: 'Leer guía de zonas horarias'
  },
  fr: {
    badge: 'Présentation produit',
    heroTitle: 'Trouvez vite le meilleur créneau. Partagez un lien. Terminez proprement.',
    heroBody:
      'whenwemeet.io est un tableau visuel de planification pour les groupes. Les participants ouvrent un lien, votent dans leur heure locale, puis l’organisateur clôture avec une réponse finale claire.',
    heroPoints: ['Pas d’inscription pour les votants', 'Heure locale par défaut', 'Mode simple d’abord, mode avancé seulement si nécessaire'],
    socialProof: 'Adapté aux points d’équipe, groupes d’étude, dîners, entretiens et plannings multi-fuseaux.',
    simpleTitle: 'Mode simple',
    simpleBody: 'Configuration rapide, grille claire, lien prêt à partager. Le chemin court est le chemin par défaut.',
    advancedTitle: 'Mode avancé',
    advancedBody: 'URL personnalisée, mot de passe, expiration, vote anonyme et contrôle plus fin quand le sondage en a besoin.',
    proofTitle: 'Ce que le produit fait bien',
    proofCards: [
      { title: 'Créer en quelques minutes', body: 'Choisissez les jours, peignez les horaires, partagez le lien. Sans cérémonie inutile.' },
      { title: 'Voter en heure locale', body: 'Les participants voient la grille dans leur fuseau horaire et ne la changent que si besoin.' },
      { title: 'Clore avec une réponse finale', body: 'L’organisateur choisit le créneau final, partage la réponse et l’ajoute au calendrier.' }
    ],
    whyTitle: 'Pourquoi les groupes l’utilisent',
    whyItems: [
      'Mieux que les fils de discussion : une source visuelle partagée.',
      'Mieux qu’un tableur : plus mobile, plus rapide et sans pièges de fuseaux horaires.',
      'Mieux que les outils de réservation génériques pour groupes informels : pas de compte pour voter et moins de friction.'
    ],
    compareTitle: 'Là où il gagne',
    compareItems: [
      'Une grille visuelle façon When2meet, avec un meilleur suivi côté organisateur.',
      'Un vrai flux de réponse finale au lieu de laisser le groupe décider ensuite dans le chat.',
      'Le mode simple reste court et les contrôles avancés restent discrets.'
    ],
    useCasesTitle: 'À utiliser pour',
    useCases: ['Point d’équipe', 'Groupe d’étude', 'Dîner', 'Boucle d’entretien', 'Planning de bénévoles', 'Coordination à distance'],
    seoTitle: 'Explorer les guides et alternatives',
    seoBody: 'Consultez le guide fuseaux horaires, le guide des sondages de disponibilité et les comparatifs pour voir où whenwemeet.io fonctionne le mieux.',
    createCta: 'Créer un sondage',
    compareCta: 'Comparer avec When2meet',
    guideCta: 'Lire le guide fuseaux horaires'
  },
  de: {
    badge: 'Produktüberblick',
    heroTitle: 'Finden Sie schnell die beste Zeit. Teilen Sie einen Link. Schließen Sie sauber ab.',
    heroBody:
      'whenwemeet.io ist ein visuelles Planungstool für Gruppen. Teilnehmer öffnen einen Link, stimmen in ihrer lokalen Zeit ab, und der Organisator schließt mit einer klaren finalen Antwort ab.',
    heroPoints: ['Keine Anmeldung für Abstimmende', 'Lokale Zeit standardmäßig', 'Einfacher Modus zuerst, erweitert nur wenn nötig'],
    socialProof: 'Geeignet für Team-Syncs, Lerngruppen, Dinner, Interviews und Planungen über mehrere Zeitzonen hinweg.',
    simpleTitle: 'Einfacher Modus',
    simpleBody: 'Schnelles Setup, klare Grid-Ansicht, sofort teilbar. Der kurze Weg ist der Standardweg.',
    advancedTitle: 'Erweiterter Modus',
    advancedBody: 'Eigene URL, Passwort, Ablaufdatum, anonyme Abstimmung und feinere Steuerung, wenn eine Umfrage mehr Struktur braucht.',
    proofTitle: 'Was das Produkt gut kann',
    proofCards: [
      { title: 'In Minuten erstellen', body: 'Tage wählen, Zeiten markieren, Link teilen. Ohne unnötige Hürden.' },
      { title: 'In lokaler Zeit abstimmen', body: 'Teilnehmer sehen das Grid in ihrer Zeitzone und ändern sie nur bei Bedarf.' },
      { title: 'Mit klarer Antwort abschließen', body: 'Organisatoren wählen den finalen Slot, teilen die Antwort und fügen sie dem Kalender hinzu.' }
    ],
    whyTitle: 'Warum Gruppen es nutzen',
    whyItems: [
      'Besser als Chat-Threads: eine gemeinsame visuelle Quelle der Wahrheit.',
      'Besser als Tabellen: mobiler, schneller und zeitzonensicher.',
      'Besser als generische Booking-Tools für lose Gruppen: keine Accounts für Abstimmende und weniger Reibung.'
    ],
    compareTitle: 'Wo es gewinnt',
    compareItems: [
      'When2meet-artiges visuelles Grid, aber mit besserem Organizer-Abschluss.',
      'Starker Final-Answer-Flow statt späterer Entscheidung im Chat.',
      'Der einfache Pfad bleibt kurz, während erweiterte Optionen nicht im Weg stehen.'
    ],
    useCasesTitle: 'Verwendbar für',
    useCases: ['Team-Sync', 'Lerngruppe', 'Abendessen', 'Interview-Loop', 'Freiwilligenplanung', 'Remote-Gruppenplanung'],
    seoTitle: 'Guides und Alternativen entdecken',
    seoBody: 'Lesen Sie den Zeitzonen-Guide, den Verfügbarkeits-Guide und Produktvergleiche, um zu sehen, wo whenwemeet.io am besten passt.',
    createCta: 'Umfrage erstellen',
    compareCta: 'Mit When2meet vergleichen',
    guideCta: 'Zeitzonen-Guide lesen'
  },
  'pt-BR': {
    badge: 'Visão geral do produto',
    heroTitle: 'Encontre o melhor horário rápido. Compartilhe um link. Feche com clareza.',
    heroBody:
      'whenwemeet.io é um quadro visual de agenda para grupos. Os participantes abrem um link, votam no horário local e o organizador fecha com uma resposta final clara.',
    heroPoints: ['Sem cadastro para votantes', 'Horário local por padrão', 'Modo simples primeiro, avançado só quando necessário'],
    socialProof: 'Funciona para sincronização de equipe, grupos de estudo, jantares, entrevistas e planos entre fusos.',
    simpleTitle: 'Modo simples',
    simpleBody: 'Configuração rápida, grade clara e link pronto para compartilhar. O caminho curto é o padrão.',
    advancedTitle: 'Modo avançado',
    advancedBody: 'URL personalizada, senha, expiração, votação anônima e mais controle quando a enquete precisa de estrutura extra.',
    proofTitle: 'O que o produto faz bem',
    proofCards: [
      { title: 'Crie em minutos', body: 'Escolha os dias, pinte os horários e compartilhe o link. Sem cerimônia desnecessária.' },
      { title: 'Vote no horário local', body: 'Os participantes veem a grade no próprio fuso e só alteram se realmente precisarem.' },
      { title: 'Feche com resposta final', body: 'O organizador escolhe o horário final, compartilha a resposta e adiciona ao calendário.' }
    ],
    whyTitle: 'Por que grupos usam',
    whyItems: [
      'Melhor que threads de chat: uma fonte visual compartilhada da verdade.',
      'Melhor que planilhas: mais amigável no celular, mais rápido e seguro para fusos.',
      'Melhor que ferramentas genéricas de booking para grupos informais: sem conta para votar e com menos atrito.'
    ],
    compareTitle: 'Onde ele vence',
    compareItems: [
      'Grade visual no estilo When2meet, mas com melhor fechamento para o organizador.',
      'Fluxo forte de resposta final em vez de deixar o grupo decidir no chat.',
      'O caminho simples continua curto enquanto os controles avançados ficam fora do caminho.'
    ],
    useCasesTitle: 'Use para',
    useCases: ['Sincronização de equipe', 'Grupo de estudo', 'Jantar', 'Rodada de entrevistas', 'Planejamento de voluntários', 'Coordenação remota'],
    seoTitle: 'Explore guias e alternativas',
    seoBody: 'Leia o guia de fusos, o guia de enquete de disponibilidade e as comparações para entender onde whenwemeet.io se encaixa melhor.',
    createCta: 'Criar enquete',
    compareCta: 'Comparar com When2meet',
    guideCta: 'Ler guia de fusos'
  },
  'zh-Hans': {
    badge: '产品概览',
    heroTitle: '快速找到最佳时间。分享一个链接。清晰完成安排。',
    heroBody:
      'whenwemeet.io 是一个面向群体的可视化排期板。参与者打开一个链接，按本地时间投票，组织者再用清晰的最终结果完成安排。',
    heroPoints: ['参与者无需注册', '默认按本地时间投票', '先提供简单模式，需要时再用高级模式'],
    socialProof: '适合团队同步、学习小组、聚餐、面试安排和跨时区协作。',
    simpleTitle: '简单模式',
    simpleBody: '快速设置、清晰网格、立即分享。最短路径就是默认路径。',
    advancedTitle: '高级模式',
    advancedBody: '自定义链接、密码、到期时间、匿名投票以及在需要更多结构时使用的细粒度控制。',
    proofTitle: '这个产品擅长什么',
    proofCards: [
      { title: '几分钟内创建', body: '选择日期、标记时间、分享链接。没有多余步骤。' },
      { title: '按本地时间投票', body: '参与者看到的是自己时区下的时间网格，只有在需要时才修改时区。' },
      { title: '用最终答案收尾', body: '组织者可以选择最终时间、分享最终结果并添加到日历。' }
    ],
    whyTitle: '团队为什么会用它',
    whyItems: [
      '比聊天线程更好：一个共享的可视化事实来源。',
      '比表格更好：更适合移动端、更快，也更安全地处理时区。',
      '比通用预约工具更适合临时群组：投票者无需账号，流程阻力更小。'
    ],
    compareTitle: '它胜出的地方',
    compareItems: [
      '保留了 When2meet 风格的可视化网格，同时让组织者后续操作更清晰。',
      '提供强的最终结果流程，而不是把决定留到聊天里。',
      '简单路径保持短小，高级控制则不会挡路。'
    ],
    useCasesTitle: '适用场景',
    useCases: ['团队同步', '学习小组', '聚餐安排', '面试流程', '志愿者排班', '远程群体协调'],
    seoTitle: '查看指南和替代方案',
    seoBody: '阅读时区指南、可用性投票指南和产品对比，看看 whenwemeet.io 最适合哪些场景。',
    createCta: '创建投票',
    compareCta: '与 When2meet 对比',
    guideCta: '阅读时区指南'
  },
  hi: {
    badge: 'उत्पाद परिचय',
    heroTitle: 'सबसे अच्छा समय जल्दी खोजें। एक लिंक साझा करें। साफ़ तरीके से समाप्त करें।',
    heroBody:
      'whenwemeet.io समूहों के लिए एक विज़ुअल शेड्यूलिंग बोर्ड है। प्रतिभागी एक लिंक खोलते हैं, अपनी स्थानीय समय-सारणी में वोट करते हैं, और आयोजक एक साफ़ अंतिम उत्तर के साथ प्रक्रिया पूरी करता है।',
    heroPoints: ['वोटरों के लिए साइन-अप नहीं', 'डिफ़ॉल्ट रूप से स्थानीय समय', 'पहले सरल मोड, ज़रूरत पर ही उन्नत मोड'],
    socialProof: 'टीम सिंक, स्टडी ग्रुप, डिनर, इंटरव्यू और अलग-अलग टाइमज़ोन वाले प्लान के लिए उपयुक्त।',
    simpleTitle: 'सरल मोड',
    simpleBody: 'तेज़ सेटअप, साफ़ ग्रिड और तुरंत साझा करने योग्य लिंक। छोटा रास्ता ही डिफ़ॉल्ट है।',
    advancedTitle: 'उन्नत मोड',
    advancedBody: 'कस्टम URL, पासवर्ड, एक्सपायरी, अनाम वोटिंग और तब अधिक नियंत्रण जब पोल को अतिरिक्त संरचना चाहिए।',
    proofTitle: 'यह उत्पाद क्या अच्छी तरह करता है',
    proofCards: [
      { title: 'कुछ मिनटों में बनाएं', body: 'दिन चुनें, समय पेंट करें, लिंक साझा करें। बिना अनावश्यक चरणों के।' },
      { title: 'स्थानीय समय में वोट करें', body: 'प्रतिभागी ग्रिड अपनी टाइमज़ोन में देखते हैं और सिर्फ़ ज़रूरत पड़ने पर उसे बदलते हैं।' },
      { title: 'अंतिम उत्तर के साथ बंद करें', body: 'आयोजक अंतिम स्लॉट चुन सकता है, उत्तर साझा कर सकता है और कैलेंडर में जोड़ सकता है।' }
    ],
    whyTitle: 'समूह इसका उपयोग क्यों करते हैं',
    whyItems: [
      'चैट थ्रेड से बेहतर: एक साझा विज़ुअल स्रोत।',
      'स्प्रेडशीट से बेहतर: मोबाइल पर आसान, तेज़ और टाइमज़ोन-सुरक्षित।',
      'अनौपचारिक समूहों के लिए सामान्य बुकिंग टूल्स से बेहतर: वोटरों के लिए कोई अकाउंट नहीं और कम घर्षण।'
    ],
    compareTitle: 'यह कहाँ बेहतर है',
    compareItems: [
      'When2meet जैसी विज़ुअल ग्रिड, लेकिन आयोजक के लिए बेहतर समापन।',
      'मज़बूत अंतिम-उत्तर प्रवाह, ताकि निर्णय चैट पर न छोड़ा जाए।',
      'सरल रास्ता छोटा रहता है और उन्नत नियंत्रण रास्ते में नहीं आते।'
    ],
    useCasesTitle: 'इनके लिए उपयोग करें',
    useCases: ['टीम सिंक', 'स्टडी ग्रुप', 'डिनर प्लान', 'इंटरव्यू लूप', 'स्वयंसेवक योजना', 'रिमोट समूह समन्वय'],
    seoTitle: 'गाइड और विकल्प देखें',
    seoBody: 'टाइमज़ोन गाइड, उपलब्धता पोल गाइड और तुलना पढ़ें ताकि समझ सकें कि whenwemeet.io कहाँ सबसे अच्छा काम करता है।',
    createCta: 'पोल बनाएं',
    compareCta: 'When2meet से तुलना करें',
    guideCta: 'टाइमज़ोन गाइड पढ़ें'
  },
  pl: {
    badge: 'Przegląd produktu',
    heroTitle: 'Znajdź najlepszy termin szybko. Udostępnij jeden link. Zamknij sprawę jasno.',
    heroBody:
      'whenwemeet.io to wizualna tablica planowania dla grup. Uczestnicy otwierają jeden link, głosują w swoim czasie lokalnym, a organizator kończy wszystko czytelną odpowiedzią końcową.',
    heroPoints: ['Brak rejestracji dla głosujących', 'Domyślnie czas lokalny', 'Najpierw tryb prosty, zaawansowany tylko gdy trzeba'],
    socialProof: 'Dobre dla synchronizacji zespołu, grup nauki, kolacji, rozmów kwalifikacyjnych i planów między strefami czasowymi.',
    simpleTitle: 'Tryb prosty',
    simpleBody: 'Szybka konfiguracja, czytelna siatka, natychmiastowy link do udostępnienia. Krótka ścieżka jest domyślna.',
    advancedTitle: 'Tryb zaawansowany',
    advancedBody: 'Własny URL, hasło, wygaśnięcie, anonimowe głosowanie i większa kontrola, gdy ankieta potrzebuje dodatkowej struktury.',
    proofTitle: 'Co produkt robi dobrze',
    proofCards: [
      { title: 'Utwórz w kilka minut', body: 'Wybierz dni, zaznacz godziny, udostępnij link. Bez zbędnej ceremonii.' },
      { title: 'Głosowanie w czasie lokalnym', body: 'Uczestnicy widzą siatkę w swojej strefie czasowej i zmieniają ją tylko wtedy, gdy potrzebują.' },
      { title: 'Zamknij z jasną odpowiedzią', body: 'Organizator wybiera finalny termin, udostępnia wynik i dodaje go do kalendarza.' }
    ],
    whyTitle: 'Dlaczego grupy tego używają',
    whyItems: [
      'Lepsze niż wątki na czacie: jedno wspólne wizualne źródło prawdy.',
      'Lepsze niż arkusze: bardziej mobilne, szybsze i bezpieczne dla stref czasowych.',
      'Lepsze niż ogólne narzędzia rezerwacyjne dla luźnych grup: brak kont dla głosujących i mniejsze tarcie.'
    ],
    compareTitle: 'Gdzie wygrywa',
    compareItems: [
      'Siatka wizualna w stylu When2meet, ale z lepszym domknięciem dla organizatora.',
      'Mocny przepływ odpowiedzi końcowej zamiast zostawiania decyzji na czacie.',
      'Prosta ścieżka pozostaje krótka, a zaawansowane kontrolki nie przeszkadzają.'
    ],
    useCasesTitle: 'Użyj do',
    useCases: ['Synchronizacja zespołu', 'Grupa nauki', 'Plan kolacji', 'Pętla rozmów', 'Planowanie wolontariuszy', 'Koordynacja zdalna'],
    seoTitle: 'Przeglądaj poradniki i alternatywy',
    seoBody: 'Przeczytaj poradnik o strefach czasowych, poradnik o ankietach dostępności i porównania produktów, aby zobaczyć, gdzie whenwemeet.io działa najlepiej.',
    createCta: 'Utwórz ankietę',
    compareCta: 'Porównaj z When2meet',
    guideCta: 'Czytaj poradnik o strefach'
  }
};

export function AboutPage() {
  const { locale } = useI18n();
  const copy = PRODUCT_COPY[locale];
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);
  const seoEntryCards = SEO_PAGES.filter((page) =>
    [
      '/alternatives/when2meet',
      '/alternatives/doodle',
      '/guides/schedule-study-group',
      '/guides/find-time-across-time-zones'
    ].includes(page.path)
  );

  return (
    <main className="min-h-screen bg-canvas px-4 py-6 font-body text-ink sm:px-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <section className="overflow-hidden rounded-[32px] border border-emerald-200 bg-white shadow-panel">
          <div className="relative p-6 sm:p-8 lg:p-10">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(16,185,129,0.16),_transparent_34%),radial-gradient(circle_at_bottom_left,_rgba(20,184,166,0.12),_transparent_28%)]" />
            <div className="relative grid gap-8 xl:grid-cols-[minmax(0,1.25fr)_390px] xl:items-start">
              <div className="min-w-0 max-w-4xl">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700">{copy.badge}</p>
                <h1 className="mt-3 max-w-4xl font-display text-[38px] leading-[0.94] tracking-[-0.04em] text-ink sm:text-[54px] lg:text-[72px]">
                  {copy.heroTitle}
                </h1>
                <p className="mt-4 max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">{copy.heroBody}</p>
                <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-slate-700">
                  {copy.heroPoints.map((item) => (
                    <span key={item} className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5">
                      {item}
                    </span>
                  ))}
                </div>
                <p className="mt-5 max-w-2xl text-sm font-medium text-emerald-800">{copy.socialProof}</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link to="/" className="inline-flex h-11 items-center rounded-xl bg-accent px-5 text-sm font-semibold text-white">
                    {copy.createCta}
                  </Link>
                  <Link to="/alternatives/when2meet" className="inline-flex h-11 items-center rounded-xl border border-emerald-300 bg-white px-5 text-sm font-semibold text-emerald-800">
                    {copy.compareCta}
                  </Link>
                  <Link to="/guides/timezone" className="inline-flex h-11 items-center rounded-xl border border-emerald-200 bg-emerald-50 px-5 text-sm font-semibold text-slate-700">
                    {copy.guideCta}
                  </Link>
                </div>
                <div className="mt-8 grid gap-4 sm:grid-cols-3">
                  <div className="rounded-3xl border border-emerald-100 bg-white/85 p-4 shadow-panel">
                    <div className="rounded-2xl border border-emerald-100 bg-canvas/70 p-4">
                      <div className="flex gap-2">
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">Mon</span>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">Tue</span>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">Wed</span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="h-9 rounded-xl border border-emerald-100 bg-white" />
                        <div className="h-9 rounded-xl border border-emerald-100 bg-white" />
                        <div className="h-9 rounded-xl border border-emerald-100 bg-white" />
                        <div className="h-9 rounded-xl border border-emerald-100 bg-emerald-100" />
                      </div>
                    </div>
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.simpleTitle}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{copy.simpleBody}</p>
                  </div>
                  <div className="rounded-3xl border border-cyan-200 bg-cyan-50/70 p-4 shadow-panel">
                    <div className="rounded-2xl border border-cyan-100 bg-white/80 p-4">
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                        <span>UTC</span>
                        <span>Local</span>
                      </div>
                      <div className="mt-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="h-3 w-14 rounded-full bg-cyan-200" />
                          <div className="h-3 flex-1 rounded-full bg-cyan-100" />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="h-3 w-14 rounded-full bg-cyan-200" />
                          <div className="h-3 flex-1 rounded-full bg-emerald-200" />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="h-3 w-14 rounded-full bg-cyan-200" />
                          <div className="h-3 flex-1 rounded-full bg-cyan-100" />
                        </div>
                      </div>
                    </div>
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.proofCards[1].title}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{copy.proofCards[1].body}</p>
                  </div>
                  <div className="rounded-3xl border border-amber-200 bg-amber-50/70 p-4 shadow-panel">
                    <div className="rounded-2xl border border-amber-100 bg-white/80 p-4">
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Final answer</div>
                        <div className="mt-2 h-4 w-3/4 rounded-full bg-emerald-200" />
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <div className="h-9 rounded-xl bg-accent/90" />
                          <div className="h-9 rounded-xl border border-emerald-200 bg-white" />
                        </div>
                      </div>
                    </div>
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.proofCards[2].title}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{copy.proofCards[2].body}</p>
                  </div>
                </div>
              </div>

              <div className="relative w-full rounded-[28px] border border-emerald-200 bg-white/90 p-4 shadow-panel backdrop-blur xl:sticky xl:top-6">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start xl:grid-cols-1">
                  <LanguageSwitcher />
                  <ThemeSwitcher className="justify-self-start" />
                </div>
                <div className="mt-4 rounded-3xl border border-emerald-100 bg-canvas/65 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.proofTitle}</p>
                  <div className="mt-4 space-y-3">
                    {copy.proofCards.map((card, index) => (
                      <div key={card.title} className={`rounded-2xl border p-4 ${index === 0 ? 'border-emerald-100 bg-white' : index === 1 ? 'border-cyan-100 bg-cyan-50/70' : 'border-amber-100 bg-amber-50/70'}`}>
                        <p className="text-sm font-semibold text-ink">{card.title}</p>
                        <p className="mt-1 text-sm leading-6 text-slate-700">{card.body}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                    <p className="text-sm font-medium leading-6 text-emerald-900">{copy.socialProof}</p>
                  </div>
                  <div className="mt-5 flex flex-col gap-3">
                    <Link to="/" className="inline-flex h-12 items-center justify-center rounded-xl bg-accent px-5 text-sm font-semibold text-white">
                      {copy.createCta}
                    </Link>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                      <Link to="/alternatives/when2meet" className="inline-flex h-11 items-center justify-center rounded-xl border border-emerald-300 bg-white px-5 text-sm font-semibold text-emerald-800">
                        {copy.compareCta}
                      </Link>
                      <Link to="/guides/timezone" className="inline-flex h-11 items-center justify-center rounded-xl border border-emerald-200 bg-white px-5 text-sm font-semibold text-slate-700">
                        {copy.guideCta}
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
          <article className="rounded-3xl border border-emerald-100 bg-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.whyTitle}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {copy.whyItems.map((item) => (
                <div key={item} className="rounded-2xl border border-emerald-100 bg-canvas/50 p-4 text-sm leading-6 text-slate-700">
                  {item}
                </div>
              ))}
            </div>
          </article>
          <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.compareTitle}</p>
            <div className="mt-4 space-y-3">
              {copy.compareItems.map((item) => (
                <div key={item} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                  {item}
                </div>
              ))}
            </div>
          </article>
        </section>

        <section className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <article className="rounded-3xl border border-emerald-100 bg-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.useCasesTitle}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {copy.useCases.map((item) => (
                <div key={item} className="rounded-2xl border border-emerald-100 bg-emerald-50/70 px-4 py-3 text-sm font-medium text-emerald-900">
                  {item}
                </div>
              ))}
            </div>
          </article>
          <article className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{copy.seoTitle}</p>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-700">{copy.seoBody}</p>
            <div className="mt-5 grid gap-3 lg:grid-cols-2">
              {seoEntryCards.map((page) => (
                <Link
                  key={page.path}
                  to={page.path}
                  className="rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-300 hover:shadow-panel"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{page.eyebrow}</p>
                  <p className="mt-2 text-sm font-semibold text-ink">{page.headline}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{page.intro}</p>
                </Link>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link to="/alternatives/when2meet" className="inline-flex h-10 items-center rounded-xl border border-emerald-300 bg-white px-4 text-sm font-semibold text-emerald-800">
                {copy.compareCta}
              </Link>
              <Link to="/guides/timezone" className="inline-flex h-10 items-center rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-slate-700">
                {copy.guideCta}
              </Link>
            </div>
          </article>
        </section>

        <section className="rounded-[32px] border border-emerald-200 bg-gradient-to-r from-emerald-900 via-teal-900 to-emerald-800 p-6 text-white shadow-panel sm:p-8">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-200">{copy.badge}</p>
              <h2 className="mt-3 font-display text-[34px] leading-[0.95] tracking-[-0.04em] sm:text-[48px]">{copy.proofTitle}</h2>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-emerald-50/90 sm:text-base">{copy.socialProof}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row xl:flex-col">
              <Link to="/" className="inline-flex h-12 items-center justify-center rounded-xl bg-white px-5 text-sm font-semibold text-emerald-900">
                {copy.createCta}
              </Link>
              <Link to="/guides/timezone" className="inline-flex h-12 items-center justify-center rounded-xl border border-white/30 bg-white/10 px-5 text-sm font-semibold text-white">
                {copy.guideCta}
              </Link>
            </div>
          </div>
        </section>

        <FooterMetaLinks className="pb-4" onOpenFeedback={() => setShowFeedbackDialog(true)} />

        <FeedbackDialog
          open={showFeedbackDialog}
          onClose={() => setShowFeedbackDialog(false)}
          sourceSurface="promo_page"
        />
      </div>
    </main>
  );
}
