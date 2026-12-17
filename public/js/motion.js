gsap.registerPlugin(ScrollTrigger);

function splitHeadlineWords(selector) {
  document.querySelectorAll(selector).forEach((heading) => {
    if (heading.dataset.gsapSplit) return;
    heading.dataset.gsapSplit = '1';
    heading.setAttribute('aria-label', heading.textContent.replace(/\s+/g, ' ').trim());

    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.trim()) textNodes.push(node);
    }

    textNodes.forEach((txtNode) => {
      const parent = txtNode.parentNode;
      // Preserve styled spans like <span>Accessible</span> as a unit
      if (parent !== heading && parent.tagName === 'SPAN') {
        const wrapper = document.createElement('span');
        wrapper.className = 'word-mask';
        wrapper.setAttribute('aria-hidden', 'true');
        const inner = document.createElement('span');
        inner.className = 'word-inner';
        parent.parentNode.insertBefore(wrapper, parent);
        wrapper.appendChild(inner);
        inner.appendChild(parent);
        return;
      }

      const frag = document.createDocumentFragment();
      const parts = txtNode.nodeValue.split(/(\s+)/);
      parts.forEach((part) => {
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
        } else if (part.length > 0) {
          const mask = document.createElement('span');
          mask.className = 'word-mask';
          mask.setAttribute('aria-hidden', 'true');
          const inner = document.createElement('span');
          inner.className = 'word-inner';
          inner.textContent = part;
          mask.appendChild(inner);
          frag.appendChild(mask);
        }
      });
      parent.replaceChild(frag, txtNode);
    });
  });
}

function splitHeroHeadlineLetters() {
  document.querySelectorAll('.home-headline .word-inner').forEach((word) => {
    const fragment = document.createDocumentFragment();
    word.textContent.split(/(\s+)/).forEach((part) => {
      if (/^\s+$/.test(part)) {
        fragment.appendChild(document.createTextNode(part));
        return;
      }

      if (!part) return;
      const heroWord = document.createElement('span');
      heroWord.className = 'hero-word';
      Array.from(part).forEach((character) => {
        const letter = document.createElement('span');
        letter.className = 'hero-letter';
        letter.textContent = character;
        heroWord.appendChild(letter);
      });
      fragment.appendChild(heroWord);
    });
    word.replaceChildren(fragment);
  });
}

function setupNavigationMenu() {
  const nav = document.querySelector('.navbar');
  const button = nav?.querySelector('.menu-toggle');
  const menu = nav?.querySelector('.nav-links');
  if (!nav || !button || !menu) return;

  const setOpen = (open) => {
    nav.classList.toggle('menu-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };

  button.addEventListener('click', () => {
    setOpen(button.getAttribute('aria-expanded') !== 'true');
  });
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  document.addEventListener('click', (event) => {
    if (!nav.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1100) setOpen(false);
  });
}

function setupScrollClimber() {
  let climber = document.querySelector('.scroll-climber');
  if (!climber) {
    climber = document.createElement('aside');
    climber.className = 'scroll-climber';
    climber.setAttribute('aria-hidden', 'true');

    const rope = document.createElement('span');
    rope.className = 'scroll-climber__rope';
    const figure = document.createElement('img');
    figure.className = 'scroll-climber__figure';
    figure.src = '/images/monkey-climber.svg';
    figure.alt = '';
    climber.append(rope, figure);
    document.body.appendChild(climber);
  }

  const figure = climber.querySelector('.scroll-climber__figure');
  if (!climber || !figure || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let frame = 0;
  const updatePosition = () => {
    frame = 0;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const progress = maxScroll > 0 ? window.scrollY / maxScroll : 0;
    const travel = Math.max(0, climber.clientHeight - figure.clientHeight);
    figure.style.setProperty('--climber-y', `${Math.min(1, Math.max(0, progress)) * travel}px`);
  };
  const scheduleUpdate = () => {
    if (!frame) frame = window.requestAnimationFrame(updatePosition);
  };

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  updatePosition();
}

document.addEventListener('DOMContentLoaded', async () => {
  setupNavigationMenu();
  setupScrollClimber();
  await window.siteContentReady;
  splitHeadlineWords('h1');
  splitHeroHeadlineLetters();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // 1. GSAP-style Hero Choreography (Eyebrow + Masked Words + Copy + CTAs)
  const heroTl = gsap.timeline({ defaults: { ease: 'expo.out' } });

  const heroAnimations = [
    ['.eyebrow', { y: 18, opacity: 0, duration: 0.65, stagger: 0.08 }],
    ['.home-headline .hero-letter', {
      yPercent: 120,
      rotation: () => gsap.utils.random(-12, 12),
      scale: 0.78,
      opacity: 0,
      duration: 0.75,
      stagger: 0.022,
      ease: 'back.out(1.7)'
    }, '-=0.25'],
    ['h1:not(.home-headline) .word-inner', {
      yPercent: 115,
      rotation: 3,
      duration: 0.85,
      stagger: 0.045,
      ease: 'back.out(1.5)'
    }, '-=0.4'],
    ['.hero-sub', { y: 24, opacity: 0, duration: 0.75 }, '-=0.5'],
    ['.hero-cta', {
      y: 20,
      opacity: 0,
      scale: 0.96,
      duration: 0.65,
      stagger: 0.08,
      ease: 'back.out(1.7)'
    }, '-=0.5']
  ];
  heroAnimations.forEach(([selector, animation, position]) => {
    const targets = gsap.utils.toArray(selector);
    if (targets.length) heroTl.from(targets, animation, position);
  });

  // 2. Ambient Crest & Badge Float (Signature GSAP continuous motion)
  gsap.to('.brand img', {
    y: -3,
    duration: 2.2,
    repeat: -1,
    yoyo: true,
    ease: 'sine.inOut'
  });

  // 3. Scroll-Triggered Card Stagger with Elastic/Expo Settling
  gsap.utils.toArray('.pop-card').forEach((card, i) => {
    gsap.from(card, {
      scrollTrigger: {
        trigger: card,
        start: 'top 86%',
        once: true
      },
      y: 44,
      scale: 0.97,
      opacity: 0,
      duration: 0.75,
      delay: (i % 3) * 0.09,
      ease: 'power3.out'
    });

    // Interactive tactile lift + micro-tilt on hover
    card.addEventListener('mouseenter', () => {
      gsap.to(card, {
        y: -8,
        scale: 1.015,
        boxShadow: '0 18px 34px rgba(17, 42, 26, 0.14)',
        duration: 0.35,
        ease: 'back.out(1.6)'
      });
    });
    card.addEventListener('mouseleave', () => {
      gsap.to(card, {
        y: 0,
        scale: 1,
        boxShadow: 'none',
        duration: 0.45,
        ease: 'power3.out'
      });
    });
  });

  // 4. Stat Strip Counter Pop
  if (document.querySelector('.stat-strip')) {
    gsap.from('.stat-cell', {
      scrollTrigger: {
        trigger: '.stat-strip',
        start: 'top 88%',
        once: true
      },
      y: 28,
      opacity: 0,
      stagger: 0.1,
      duration: 0.7,
      ease: 'back.out(1.3)'
    });
  }

  // 5. Magnetic Spring Buttons
  document.querySelectorAll('.btn-primary, .btn-outline').forEach((btn) => {
    btn.addEventListener('mousemove', (e) => {
      const rect = btn.getBoundingClientRect();
      const x = (e.clientX - rect.left - rect.width / 2) * 0.22;
      const y = (e.clientY - rect.top - rect.height / 2) * 0.22;
      gsap.to(btn, { x, y, duration: 0.25, ease: 'power2.out' });
    });
    btn.addEventListener('mouseleave', () => {
      gsap.to(btn, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1, 0.45)' });
    });
  });
});
