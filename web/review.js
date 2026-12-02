/* The model files register pure calculations. The views only render their evidence. */
(() => {
  'use strict';
  const models = new Map();
  window.WhyLabReview = Object.freeze({register(topic) {
    if (models.has(topic.id)) throw new Error('专题重复：' + topic.id);
    models.set(topic.id, topic);
  }});
  const byId = id => document.getElementById(id);
  const topicUrl = id => '/review.html?topic=' + encodeURIComponent(id);
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }
  function heatNumber(value) {
    if (typeof value === 'number') return value;
    const match = String(value).trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%)?$/i);
    return match ? Number(match[1]) / (match[2] ? 100 : 1) : NaN;
  }
  function plot(width, height, label) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.classList.add('review-plot');
    svg.style.setProperty('--plot-width', width + 'px');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    const add = (tag, attrs, text) => {
      const node = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      if (text !== undefined) node.textContent = text;
      svg.append(node);
    };
    return {svg, add};
  }
  function diagram(svg, caption) {
    const figure = el('figure', 'review-diagram');
    const scroll = el('div', 'review-diagram-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', svg.getAttribute('aria-label'));
    scroll.append(svg);
    figure.append(scroll, el('figcaption', '', caption));
    return figure;
  }
  function alignmentPlot(panel, fields) {
    const source = panel.rows.map(row => row[0]), target = panel.columns.slice(1);
    const links = panel.cellControls.map(control => control.options.indexOf(fields.namedItem(control.key).value));
    const names = source.map((word, i) => word + ' → ' + target[links[i]]);
    const width = 310, labelWidth = 49;
    const {svg, add} = plot(width, 108, '指定词对齐：' + names.join('，'));
    const x = (i, n) => labelWidth + (i + 0.5) * (width - labelWidth) / n;
    links.forEach((j, i) => add('line', {x1:x(i,source.length), y1:35, x2:x(j,target.length), y2:74, class:'chosen-edge'}));
    for (const [row, y, axis] of [[source,23,'源词'],[target,86,'目标位']]) {
      add('text', {x:4, y:y+4, class:'plot-axis'}, axis);
      row.forEach((word,i) => {
        const cx = x(i,row.length);
        const used = row === source || links.includes(i);
        add('rect', {x:cx-25,y:y-12,width:50,height:24,rx:3,class:used ? 'plot-word selected' : 'plot-word'});
        add('text', {x:cx,y:y+4}, word);
      });
    }
    return diagram(svg, '指定对齐　' + names.join('　 /　'));
  }
  function pathPlot(path) {
    const {positions, states, selected, starts, transitions} = path;
    const width = Math.max(272, positions.length * 70), height = 37 + states.length * 34;
    const names = positions.map((word,i) => word + ' ' + states[selected[i]]);
    const {svg, add} = plot(width,height,'最佳路径：' + names.join('，'));
    const x = t => (t + 0.5) * width / positions.length;
    const y = k => 46 + k * 34;
    const allowedState = (t,k) => t > 0 || !starts || starts.includes(k);
    for (let t = 1; t < positions.length; t++) {
      for (let i = 0; i < states.length; i++) {
        for (let j = 0; j < states.length; j++) {
          if (allowedState(t-1,i) && (!transitions || transitions[i][j])) {
            add('line',{x1:x(t-1),y1:y(i),x2:x(t),y2:y(j),class:'other-edge'});
          }
        }
      }
      add('line',{x1:x(t-1),y1:y(selected[t-1]),x2:x(t),y2:y(selected[t]),class:'chosen-edge'});
    }
    positions.forEach((word,t) => {
      add('text',{x:x(t),y:17},word);
      states.forEach((name,k) => {
        if (!allowedState(t,k)) return;
        add('rect',{x:x(t)-14,y:y(k)-11,width:28,height:22,rx:3,class:k === selected[t] ? 'plot-word selected' : 'plot-word'});
        add('text',{x:x(t),y:y(k)+4},name);
      });
    });
    return diagram(svg, '整句最优路径　' + selected.map(k => states[k]).join(' → '));
  }
  function makeTable(panel, fields, selectCell) {
    const wrapper = el('div', 'review-table-wrap');
    const table = el('table', panel.heat ? 'review-table is-heat' : 'review-table');
    const head = table.createTHead().insertRow();
    for (const [index, name] of panel.columns.entries()) {
      const numeric = index > 0 && panel.rows.some(row => Number.isFinite(heatNumber(row[index])));
      const cell = el('th', numeric ? 'numeric' : '', name);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = table.createTBody();
    let peak = 0;
    if (panel.heat) {
      for (const row of panel.rows) for (const cell of row.slice(1)) {
        const number = heatNumber(cell);
        if (Number.isFinite(number)) peak = Math.max(peak, Math.abs(number));
      }
    }
    for (const [r, row] of panel.rows.entries()) {
      const line = body.insertRow();
      if (r === panel.focusRow) line.setAttribute('aria-current', 'true');
      row.forEach((value, i) => {
        const cell = el(i ? 'td' : 'th', '', value);
        if (!i) cell.scope = 'row';
        const number = heatNumber(value);
        if (i && Number.isFinite(number)) cell.classList.add('numeric');
        if (i && peak && Number.isFinite(number)) {
          cell.style.setProperty('--intensity', (Math.abs(number) / peak * 36).toFixed(2) + '%');
          cell.classList.add('heat');
          if (number < 0) cell.classList.add('negative');
        }
        const binding = i && panel.cellControls?.[r];
        if (binding) {
          const option = binding.options[i-1];
          const button = el('button','review-cell',value);
          button.type = 'button';
          button.dataset.reviewKey = binding.key;
          button.dataset.reviewOption = option;
          button.setAttribute('aria-label', row[0] + ' 对齐到 ' + panel.columns[i] + '，得分 ' + value);
          button.setAttribute('aria-pressed', String(fields.namedItem(binding.key).value === option));
          button.addEventListener('click', () => selectCell(binding.key, option));
          cell.classList.add('review-choice');
          cell.replaceChildren(button);
        }
        line.append(cell);
      });
    }
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', panel.title + '，数据表');
    wrapper.append(table);
    return wrapper;
  }
  function makeBars(panel) {
    const {bars} = panel;
    const maximum = panel.barMax ?? Math.max(1, Math.ceil(Math.max(...bars.map(item => Number(item[1])))));
    const chart = el('div', 'review-bar-chart');
    const list = el('ul', 'review-bars');
    const axis = el('div', 'review-bar-axis');
    const ticks = el('span', 'bar-ticks');
    for (const tick of [0, maximum / 2, maximum]) ticks.append(el('span', '', tick));
    axis.append(ticks);
    for (const [label, value] of bars) {
      const item = el('li');
      const track = el('span', 'bar-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = el('span');
      fill.style.width = (Number(value) / maximum * 100) + '%';
      track.append(fill);
      item.append(el('span', 'bar-label', label), track, el('strong', '', value));
      list.append(item);
    }
    chart.append(list, axis);
    return chart;
  }
  function renderResult(result, fields, selectCell) {
    const metrics = result.metrics.map(([name, value]) => {
      const metric = el('div');
      metric.append(el('dt', '', name), el('dd', '', value));
      return metric;
    });
    byId('review-metrics').replaceChildren(...metrics);
    const panels = result.panels.map(panel => {
      const section = el('section', 'review-card review-panel');
      section.append(el('h2', '', panel.title));
      if (panel.note) section.append(el('p', 'review-note', panel.note));
      if (panel.cellControls) section.append(alignmentPlot(panel, fields));
      if (panel.path) section.append(pathPlot(panel.path));
      if (panel.columns) section.append(makeTable(panel, fields, selectCell));
      if (panel.bars) section.append(makeBars(panel));
      if (panel.steps) {
        const list = el('ol', 'review-steps');
        for (const step of panel.steps) list.append(el('li', '', step));
        section.append(list);
      }
      return section;
    });
    byId('review-panels').replaceChildren(...panels);
    byId('review-summary').textContent = result.summary;
  }
  function showTopic(topic) {
    byId('review-index').hidden = true;
    byId('review-crumb-separator').hidden = false;
    byId('review-crumb-index').hidden = false;
    byId('review-topic').hidden = false;
    byId('topic-source').textContent = topic.group + ' · 复习资料 ' + topic.pages;
    byId('topic-title').textContent = topic.title;
    byId('topic-description').textContent = topic.description;
    document.title = topic.title + ' · NLP WhyLab';
    const form = byId('review-controls');
    const values = {};
    const sliders = new Map();
    function selectCell(key, option) {
      form.elements.namedItem(key).value = option;
      update();
      const button = Array.from(byId('review-panels').querySelectorAll('.review-cell')).find(
        cell => cell.dataset.reviewKey === key && cell.dataset.reviewOption === option
      );
      button?.focus({preventScroll:true});
    }
    function update() {
      for (const field of form.elements) {
        if (!field.name) continue;
        values[field.name] = field.value;
        if (sliders.has(field.name)) sliders.get(field.name).value = field.value;
      }
      for (const spec of topic.controls) {
        if (spec.when) {
          const field = form.elements.namedItem(spec.key);
          field.parentElement.hidden = !Object.entries(spec.when).every(([key, allowed]) => allowed.includes(values[key]));
        }
      }
      renderResult(topic.compute(values), form.elements, selectCell);
    }
    for (const spec of topic.controls) {
      const label = el('label', 'review-field');
      const caption = el('span', '', spec.label);
      const field = el(spec.options ? 'select' : 'input');
      field.name = spec.key;
      field.id = 'review-field-' + spec.key;
      label.htmlFor = field.id;
      if (spec.options) {
        for (const [value, name] of spec.options) field.add(new Option(name, value, String(value) === String(spec.value)));
      } else {
        field.type = 'range';
        field.min = spec.min; field.max = spec.max; field.step = spec.step;
        field.defaultValue = spec.value;
        const output = el('output');
        output.htmlFor.add(field.id);
        sliders.set(spec.key, output);
        caption.append(output);
      }
      field.value = spec.value;
      label.append(caption, field);
      form.append(label);
    }
    form.addEventListener('input', update);
    form.addEventListener('submit', event => event.preventDefault());
    byId('review-reset').addEventListener('click', () => {form.reset(); update();});
    const picker = byId('topic-switch');
    picker.value = topic.id;
    picker.addEventListener('change', () => location.assign(topicUrl(picker.value)));
    update();
  }
  document.addEventListener('DOMContentLoaded', () => {
    const groups = new Map();
    for (const topic of models.values()) {
      if (!groups.has(topic.group)) groups.set(topic.group, []);
      groups.get(topic.group).push(topic);
    }
    for (const [group, topics] of groups) {
      const section = el('section', 'review-group');
      section.append(el('h2', '', group));
      const grid = el('div', 'review-grid');
      const options = el('optgroup');
      options.label = group;
      for (const topic of topics) {
        const link = el('a', 'review-catalog-card');
        link.href = topicUrl(topic.id);
        link.append(el('h3', '', topic.title), el('p', '', topic.description), el('small', '', topic.pages));
        grid.append(link);
        options.append(new Option(topic.title, topic.id));
      }
      section.append(grid);
      byId('review-groups').append(section);
      byId('topic-switch').append(options);
    }
    const id = new URL(location.href).searchParams.get('topic');
    if (models.has(id)) showTopic(models.get(id));
    else if (id || models.size === 0) {
      const message = byId('review-error');
      message.textContent = models.size ? '未找到这个专题，请从下方目录重新选择。' : '专题未能载入，请刷新页面。';
      message.hidden = false;
    }
  });
})();
