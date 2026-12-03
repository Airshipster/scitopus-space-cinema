const titleCollator = new Intl.Collator("ru");

export function createTimeline(films) {
    const sorted = [ ...films ].sort((a, b) => a.year - b.year || titleCollator.compare(a.title, b.title)), years = new Map, events = [], byId = new Map;
    for (const film of sorted) {
        if (!years.has(film.year)) years.set(film.year, []);
        years.get(film.year).push(film);
    }
    for (const [year, items] of years) items.forEach((film, index) => {
        const event = {
            film: film,
            time: year + (index + .5) / items.length,
            index: index,
            count: items.length
        };
        events.push(event);
        byId.set(film.id, event);
    });
    return {
        events: events,
        byId: byId,
        years: years,
        countAt(time) {
            let lo = 0, hi = events.length;
            while (lo < hi) {
                const m = lo + hi >>> 1;
                if (events[m].time <= time) lo = m + 1; else hi = m;
            }
            return lo;
        },
        visibleAt(time) {
            return events.slice(0, this.countAt(time)).map(e => e.film);
        }
    };
}

export function russianCount(value, one, few, many) {
    const n = Math.abs(Math.trunc(value)), ten = n % 10, hundred = n % 100;
    return ten === 1 && hundred !== 11 ? one : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many;
}

export const workWord = n => russianCount(n, "работа", "работы", "работ");

export const filmCountWord = n => russianCount(n, "произведение", "произведения", "произведений");