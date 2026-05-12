export default function decorate(block) {
  const rows = [...block.children];

  // First row containing only a picture becomes the full-bleed background
  if (rows[0]) {
    const pic = rows[0].querySelector('picture');
    if (pic) {
      rows[0].classList.add('teaser-background');
    }
  }

  // Remaining rows form the content overlay
  const contentWrapper = document.createElement('div');
  contentWrapper.classList.add('teaser-content');
  rows.slice(1).forEach((row) => {
    const cell = row.firstElementChild || row;
    while (cell.firstChild) contentWrapper.appendChild(cell.firstChild);
  });

  // Wrap the standalone link as an accented button if not already
  contentWrapper.querySelectorAll('p > a').forEach((a) => {
    if (!a.classList.contains('button')) {
      a.classList.add('button', 'accent');
    }
  });

  block.appendChild(contentWrapper);
}
