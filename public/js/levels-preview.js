document.addEventListener('DOMContentLoaded', function () {
    const preview = document.querySelector('.level-card-demo-inner');
    if (!preview) return;

    const toggles = document.querySelectorAll('.levels-feature-list input[type="checkbox"]');
    const avatar = preview.querySelector('.level-demo-avatar')?.closest('div');
    const progress = preview.querySelector('.level-demo-progress')?.closest('div');
    const waves = preview.querySelector('.level-demo-waves');
    const background = document.querySelector('.level-card-demo');
    const level = preview.querySelector('.level-demo-meta span:last-child');
    const xp = preview.querySelector('.level-demo-meta span:first-child');
    const nick = preview.querySelector('.level-demo-name');
    const totalXp = preview.querySelector('.level-demo-total');
    const rank = preview.querySelector('.level-demo-rank');

    const map = {
        show_avatar: avatar,
        show_progress: progress,
        show_waves: waves,
        show_background: background,
        show_level: level,
        show_xp: xp,
        show_nick: nick,
        show_total_xp: totalXp,
        show_rank: rank,
    };

    toggles.forEach(toggle => {
        toggle.addEventListener('change', function () {
            const el = map[this.name];
            if (!el) return;
            if (this.checked) {
                el.style.display = '';
            } else {
                el.style.display = 'none';
            }
        });
    });
});
