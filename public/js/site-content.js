window.siteContentReady = fetch('/api/site-content', { cache: 'no-store' })
  .then(async (response) => {
    if (!response.ok) {
      console.error(`Could not load editable site content (HTTP ${response.status}).`);
      return;
    }
    const data = await response.json();

    Object.entries(data.content || {}).forEach(([key, value]) => {
      document.querySelectorAll(`[data-site-content="${key}"]`).forEach((element) => {
        const currentText = element.textContent.replace(/\s+/g, ' ').trim();
        const newText = value.replace(/\s+/g, ' ').trim();
        if (currentText !== newText) element.textContent = value;
      });
    });

    Object.entries(data.images || {}).forEach(([key, image]) => {
      document.querySelectorAll(`[data-site-image="${key}"]`).forEach((element) => {
        element.src = image.url;
        element.alt = image.alt || '';
      });
    });

    document.querySelectorAll('[data-site-href]').forEach((element) => {
      const key = element.dataset.siteHref;
      const value = data.content?.[key];
      if (!value) return;
      if (key === 'contact.phone') element.href = `tel:${value.replace(/[^\d+]/g, '')}`;
      if (key === 'contact.email') element.href = `mailto:${value}`;
      if (key === 'contact.map_url') element.href = value;
    });
  })
  .catch((error) => {
    console.error('Could not load editable site content:', error);
  });
