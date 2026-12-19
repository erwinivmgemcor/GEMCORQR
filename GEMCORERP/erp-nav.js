// ============================================================
// GEMCOR ERP — Navigation & Layout System v8.6
// ============================================================

(function() {
  'use strict';

  var NAV_GROUPS = [
    {
      // Messages — nasa pinaka-itaas para agad makita kung may bagong message
      id: 'messages-top',
      label: '',
      divider: true,
      items: [
        {
          id: 'chat',
          label: 'Messages',
          icon: 'bi-chat-dots',
          href: 'chat.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'gpiivm', 'procurement', 'finance', 'management', 'dev'],
          badgeId: 'chatBadgeSidebar'
        }
      ]
    },
    {
      id: 'main',
      label: '',
      items: [
        {
          id: 'management-dashboard',
          label: 'Dashboard',
          icon: 'bi-grid-1x2',
          href: 'management-dashboard.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        },
        {
          id: 'stock-monitor',
          label: 'Stock Monitor',
          icon: 'bi-box-seam',
          href: 'stock-monitor.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'admin-users',
          label: 'User Management',
          icon: 'bi-people-fill',
          href: 'admin-users.html',
          roles: ['dev'],
          devOnly: true
        },
        {
          id: 'admin-supabase',
          label: 'Supabase Admin',
          icon: 'bi-database-fill-gear',
          href: 'admin-supabase.html',
          roles: ['dev'],
          devOnly: true
        },
        {
          id: 'warehouse-kpi',
          label: 'Warehouse KPI',
          icon: 'bi-speedometer2',
          href: 'warehouse-kpi.html',
          roles: ['warehouse', 'management', 'dev'],
          adminOnly: true
        },
        {
          id: 'system-health',
          label: 'System Health',
          icon: 'bi-activity',
          href: 'system-health.html',
          roles: ['dev'],
          devOnly: true
        }
      ]
    },
    {
      // Catmon Plant — lahat ng department ay nag-a-update sa sheet; dito makikita ang consolidated na dashboard
      id: 'plant',
      label: 'Catmon Plant',
      items: [
        {
          id: 'plant-monitor',
          label: 'Plant Monitoring',
          icon: 'bi-diagram-3',
          href: 'plant-monitor.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'procurement', 'finance', 'management', 'dev']
        }
      ]
    },
    {
      id: 'inventory',
      label: 'Inventory',
      items: [
        {
          id: 'item-catalog',
          label: 'Item Catalog',
          icon: 'bi-journal-text',
          href: 'item-catalog.html',
          roles: ['procurement', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'gpiivm', 'finance', 'management', 'dev']
        },
        {
          id: 'inventory-count',
          label: 'Inventory Count',
          icon: 'bi-clipboard-check',
          href: 'inventory-count.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'replenishment',
          label: 'Replenishment & PRFs',
          icon: 'bi-cart-plus-fill',
          href: 'replenishment.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'barcode-generator',
          label: 'Barcode Generator',
          icon: 'bi-upc-scan',
          href: 'barcode-generator.html',
          roles: ['warehouse', 'management', 'dev']
        }
      ]
    },
    {
      id: 'documents',
      label: 'Documents',
      items: [
        {
          id: 'all-requests',
          label: 'All Requests',
          icon: 'bi-inbox',
          href: 'all-requests.html',
          roles: ['warehouse', 'management', 'dev'],
          badgeId: 'allReqBadgeSidebar'
        },
        {
          id: 'mrif-list',
          label: 'MRIF — Issuance',
          icon: 'bi-box-arrow-up-right',
          href: 'mrif-list.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'mrr-list',
          label: 'MRR — Receiving',
          icon: 'bi-box-arrow-in-down',
          href: 'mrr-list.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'mrs-list',
          label: 'MRS — Returns',
          icon: 'bi-arrow-counterclockwise',
          href: 'mrs-list.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'edit-requests',
          label: 'Edit Requests',
          icon: 'bi-pencil-square',
          href: 'edit-requests.html',
          roles: ['warehouse', 'management', 'dev'],
          badgeId: 'editReqBadgeSidebar'
        },
        {
          id: 'ai-agency',
          label: 'Operations Floor',
          icon: 'bi-buildings',
          href: 'ai-agency.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'sof-tracker',
          label: 'SOF Tracker',
          icon: 'bi-file-earmark-ruled',
          href: 'sof-tracker.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'project-costing',
          label: 'Project Costing',
          icon: 'bi-cash-coin',
          href: 'project-costing.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        },
        {
          id: 'mrif-budget',
          label: 'MRIF Material Budget',
          icon: 'bi-shield-lock',
          href: 'mrif-budget.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        }
      ]
    },
    {
      id: 'reports',
      label: 'Reports',
      items: [
        {
          id: 'weekly-monitor',
          label: 'Weekly Monitoring',
          icon: 'bi-calendar-week',
          href: 'weekly-monitor.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'mrif-monitoring',
          label: 'MRIF Monitoring',
          icon: 'bi-clipboard-data',
          href: 'mrif-monitoring.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        },
        {
          id: 'prf-sign',
          label: 'Sign PRF',
          icon: 'bi-pen',
          href: 'prf-sign.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'prf-monitor',
          label: 'PRF Monitor',
          icon: 'bi-file-earmark-text',
          href: 'replenishment.html#prfs',
          roles: ['procurement', 'management', 'dev']
        },
        {
          id: 'mrr-monitoring',
          label: 'MRR Monitoring',
          icon: 'bi-clipboard-check',
          href: 'mrr-monitoring.html',
          roles: ['warehouse', 'procurement', 'management', 'dev']
        },
        {
          id: 'mrs-monitoring',
          label: 'MRS Monitoring',
          icon: 'bi-arrow-counterclockwise',
          href: 'mrs-monitoring.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'item-in-out',
          label: 'Item In & Out',
          icon: 'bi-arrow-left-right',
          href: 'item-in-out.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'imported-monitor',
          label: 'Imported Items',
          icon: 'bi-airplane',
          href: 'imported-monitor.html',
          roles: ['warehouse', 'procurement', 'engineering', 'management', 'dev']
        },
        {
          id: 'monthly-movement',
          label: 'Monthly Movement',
          icon: 'bi-table',
          href: 'monthly-movement.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'aging-monitor',
          label: 'Aging Monitor',
          icon: 'bi-hourglass-split',
          href: 'aging-monitor.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'fixed-assets',
          label: 'Asset Management',
          icon: 'bi-building-gear',
          href: 'fixed-assets.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        },
        {
          id: 'capex',
          label: 'CAPEX & Accountability',
          icon: 'bi-clipboard2-check',
          href: 'capex.html',
          roles: ['warehouse', 'finance', 'procurement', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'management', 'dev']
        },
        {
          id: 'ar-form',
          label: 'AR (Acknowledgement Receipt)',
          icon: 'bi-receipt-cutoff',
          href: 'ar-form.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'hot-dipped',
          label: 'Hot Dipped Monitoring',
          icon: 'bi-fire',
          href: 'hot-dipped.html',
          roles: ['warehouse', 'management', 'dev']
        },
        {
          id: 'scrap-monitor',
          label: 'Scrap Monitoring',
          icon: 'bi-recycle',
          href: 'scrap-monitor.html',
          roles: ['warehouse', 'finance', 'management', 'dev']
        },
        {
          id: 'process-history',
          label: 'Process History',
          icon: 'bi-clock-history',
          href: 'process-history.html',
          roles: ['warehouse', 'management', 'dev']
        }
      ]
    },
    {
      id: 'production',
      label: 'Production',
      items: [
        {
          id: 'my-requests',
          label: 'My Requests',
          icon: 'bi-list-check',
          href: 'my-requests.html',
          roles: ['production', 'engineering', 'logistics', 'qc', 'qcas']
        },
        {
          id: 'sof-tracker',
          label: 'SOF Tracker',
          icon: 'bi-file-earmark-ruled',
          href: 'sof-tracker.html',
          roles: ['production']
        },
        {
          id: 'project-costing',
          label: 'Project Costing',
          icon: 'bi-cash-coin',
          href: 'project-costing.html',
          roles: ['production', 'engineering']
        },
        {
          id: 'mrif-budget',
          label: 'MRIF Material Budget',
          icon: 'bi-shield-lock',
          href: 'mrif-budget.html',
          roles: ['production', 'engineering', 'logistics', 'qc', 'qcas']
        },
        {
          id: 'new-mrif-group',
          label: 'New MRIF — Request',
          icon: 'bi-box-arrow-up-right',
          roles: ['production', 'engineering', 'logistics', 'qc', 'qcas'],
          type: 'submenu',
          items: [
            {
              id: 'new-mrif',
              label: 'With JO',
              icon: 'bi-hash',
              href: 'new-mrif.html',
              roles: ['production', 'engineering', 'logistics', 'qc', 'qcas']
            },
            {
              id: 'new-mrif-manual',
              label: 'Manual (No JO)',
              icon: 'bi-pencil-square',
              href: 'new-mrif-manual.html',
              roles: ['production', 'engineering', 'logistics', 'qc', 'qcas']
            }
          ]
        },
        {
          id: 'new-mrs-group',
          label: 'New MRS — Return',
          icon: 'bi-arrow-counterclockwise',
          roles: ['production', 'qc', 'qcas'],
          type: 'submenu',
          items: [
            {
              id: 'new-mrs',
              label: 'With JO',
              icon: 'bi-hash',
              href: 'new-mrs.html',
              roles: ['production', 'qc', 'qcas']
            },
            {
              id: 'new-mrs-manual',
              label: 'Manual (No JO)',
              icon: 'bi-pencil-square',
              href: 'new-mrs-manual.html',
              roles: ['production', 'qc', 'qcas']
            }
          ]
        }
      ]
    },
    {
      id: 'facilities',
      label: 'Facilities',
      items: [
        {
          id: 'room-reservation',
          label: 'Room Reservation',
          icon: 'bi-calendar-check',
          href: 'room-reservation.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'gpiivm', 'procurement', 'finance', 'management', 'dev']
        }
      ]
    },
    {
      id: 'breakroom',
      label: 'Break Room',
      items: [
        {
          id: 'block-blast',
          label: 'Crate Blast',
          icon: 'bi-controller',
          href: 'block-blast.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'gpiivm', 'procurement', 'finance', 'management', 'dev']
        }
      ]
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'tickets',
          label: 'Tickets',
          icon: 'bi-life-preserver',
          href: 'tickets.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'gpiivm', 'procurement', 'finance', 'management', 'dev']
        },
        {
          id: 'system-docs',
          label: 'System Documentation',
          icon: 'bi-journal-richtext',
          href: 'system-docs.html',
          roles: ['warehouse', 'management', 'dev'],
          adminOnly: true
        },
        {
          id: 'about',
          label: 'About GEMCOR ERP',
          icon: 'bi-info-circle',
          href: 'about.html',
          roles: ['warehouse', 'production', 'engineering', 'logistics', 'qc', 'qcas', 'hr', 'gpiivm', 'procurement', 'finance', 'management', 'dev']
        }
      ]
    }
  ];

  var PAGE_TITLES = {
    'management-dashboard': 'Management Dashboard',
    'stock-monitor': 'Stock Monitor',
    'admin-users': 'User Management',
    'admin-supabase': 'Supabase Admin Console',
    'system-health': 'System Health',
    'inventory-count': 'Inventory Count',
    'replenishment': 'Replenishment & PRFs',
    'barcode-generator': 'Barcode Generator',
    'all-requests': 'All Requests',
    'mrif-list': 'MRIF List',
    'new-mrr-manual': 'New MRR', // ✅ Idinagdag para lumabas sa Topbar
    'mrr-list': 'MRR List',
    'mrs-list': 'MRS List',
    'prf-monitor': 'PRF Monitor',
    'edit-requests': 'Edit Requests',
    'ai-agency': 'Operations Floor',
    'sof-tracker': 'SOF Tracker',
    'project-costing': 'Project Costing',
    'mrif-budget': 'MRIF Material Budget',
    'plant-monitor': 'Catmon Plant Monitoring',
    'mrif-monitoring': 'MRIF Monitoring',
    'mrr-monitoring': 'MRR Monitoring',
    'mrs-monitoring': 'MRS Monitoring',
    'item-in-out': 'Item In & Out',
    'imported-monitor': 'Imported Items Monitor',
    'weekly-monitor': 'Weekly Monitoring',
    'monthly-movement': 'Monthly Movement',
    'aging-monitor': 'Aging Monitor',
    'fixed-assets': 'Asset Management',
    'capex': 'CAPEX & Accountability',
    'room-reservation': 'Room Reservation',
    'ar-form': 'AR (Acknowledgement Receipt)',
    'hot-dipped': 'Hot Dipped Monitoring',
    'scrap-monitor': 'Scrap Monitoring',
    'usage-entry': 'Usage Entry',
    'process-history': 'Process History',
    'warehouse-kpi': 'Warehouse KPI',
    'system-docs': 'System Documentation',
    'chat': 'Messages',
    'my-requests': 'My Requests',
    'new-mrif': 'New MRIF — With JO',
    'new-mrif-manual': 'New MRIF — Manual (No JO)',
    'new-mrr': 'New MRR',
    'new-mrs': 'New MRS — With JO',
    'new-mrs-manual': 'New MRS — Manual (No JO)',
    'block-blast': 'Break Room',
    'tickets': 'Tickets',
    'about': 'About GEMCOR ERP'
  };

  var STORAGE_KEYS = {
    sidebarCollapsed: 'erp_sidebar_collapsed',
    theme: 'erp_theme'
  };

  function _getUserRole() {
    try { return localStorage.getItem('ivm_userRole') || ''; } catch(e) { return ''; }
  }

  function _getCurrentPage() {
    var path = window.location.pathname;
    var pages = Object.keys(PAGE_TITLES);
    // 1) exact file name match: /new-mrif-manual.html -> 'new-mrif-manual'
    var file = path.substring(path.lastIndexOf('/') + 1).replace(/\.html?$/i, '');
    if (file && PAGE_TITLES[file] !== undefined) return file;
    // 2) fallback: the LONGEST key contained in the path (so 'new-mrif-manual' beats 'new-mrif')
    var best = '';
    for (var i = 0; i < pages.length; i++) {
      if (path.indexOf(pages[i]) !== -1 && pages[i].length > best.length) best = pages[i];
    }
    return best;
  }

  function _isAllowed(item, userRole) {
    if (item.devOnly) return userRole === 'dev';
    if (item.adminOnly) {
      var isAdmin = localStorage.getItem('ivm_isAdmin') === 'true';
      if (!isAdmin && userRole !== 'management' && userRole !== 'dev') return false;
    }
    if (!item.roles) return true;
    return item.roles.indexOf(userRole) !== -1;
  }

  function _getUserInfo() {
    var info = { username: '', fullname: '', role: '', department: '', initials: '', avatar: '' };
    try {
      info.username = localStorage.getItem('ivm_username') || '';
      info.fullname = localStorage.getItem('ivm_userFullname') || info.username;
      info.role = localStorage.getItem('ivm_userRole') || '';
      info.department = localStorage.getItem('ivm_userDepartment') || '';
      info.avatar = localStorage.getItem('ivm_avatar') || '';
      if (info.fullname) {
        var parts = info.fullname.trim().split(/\s+/);
        if (parts.length >= 2) {
          info.initials = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
        } else if (parts[0]) {
          info.initials = parts[0].substring(0, 2).toUpperCase();
        }
      }
    } catch(e) {}
    return info;
  }

  function _isCollapsed() {
    try { return localStorage.getItem(STORAGE_KEYS.sidebarCollapsed) === 'true'; } catch(e) { return false; }
  }

  function _setCollapsed(collapsed) {
    try { localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, String(collapsed)); } catch(e) {}
  }

  function _escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function _removeOldNav() {
    var selectors = ['nav.erp-topbar', '.erp-topbar', '#erpNavBar', '#erpSidebar', '#erpThinTopbar', '#erpSidebarBackdrop', '.erp-mobile-menu-btn'];
    selectors.forEach(function(sel) {
      document.querySelectorAll(sel).forEach(function(el) { el.remove(); });
    });
    var oldNotif = document.getElementById('erpNotifContainer');
    if (oldNotif) oldNotif.remove();
  }

  function _buildSidebar(userRole, currentPage) {
    var sidebar = document.createElement('aside');
    sidebar.id = 'erpSidebar';
    sidebar.className = 'erp-sidebar' + (_isCollapsed() ? ' collapsed' : '');

    var brand = document.createElement('div');
    brand.className = 'erp-sidebar-brand';
    var toggleIcon = _isCollapsed() ? 'bi bi-chevron-right' : 'bi bi-chevron-left';

    brand.innerHTML =
      '<img src="../gemcor-logo.png" alt="GEMCOR" class="erp-sidebar-logo" onerror="this.style.display=\'none\'">' +
      '<div class="erp-sidebar-brand-text">' +
        '<div class="erp-sidebar-brand-main">GEMCOR ERP</div>' +
        '<div class="erp-sidebar-brand-sub">Inventory System</div>' +
      '</div>' +
      '<button class="erp-sidebar-toggle" type="button" title="Toggle sidebar" aria-label="Toggle sidebar">' +
        '<i class="' + toggleIcon + '"></i>' +
      '</button>';

    var toggleBtn = brand.querySelector('.erp-sidebar-toggle');
    toggleBtn.addEventListener('click', function(e) {
      e.preventDefault();
      e.stopPropagation();
      var willCollapse = !sidebar.classList.contains('collapsed');
      if (willCollapse) {
        sidebar.classList.add('collapsed');
        document.body.classList.add('erp-sidebar-collapsed');
      } else {
        sidebar.classList.remove('collapsed');
        document.body.classList.remove('erp-sidebar-collapsed');
      }
      _setCollapsed(willCollapse);
      var icon = toggleBtn.querySelector('i');
      if (icon) icon.className = willCollapse ? 'bi bi-chevron-right' : 'bi bi-chevron-left';
    });

    sidebar.appendChild(brand);

    var nav = document.createElement('nav');
    nav.className = 'erp-sidebar-nav';

    NAV_GROUPS.forEach(function(group) {
      var allowedItems = group.items.filter(function(item) { return _isAllowed(item, userRole); });
      if (allowedItems.length === 0) return;

      if (group.label) {
        var label = document.createElement('div');
        label.className = 'erp-sidebar-group-label';
        label.textContent = (group.id === 'production' && userRole !== 'production') ? 'Requests' : group.label;
        nav.appendChild(label);
      }

      allowedItems.forEach(function(item) {
        if (item.type === 'submenu' && item.items && item.items.length > 0) {
          var allowedSubItems = item.items.filter(function(sub) { return _isAllowed(sub, userRole); });
          if (allowedSubItems.length === 0) return;

          var subActive = allowedSubItems.some(function(sub) { return sub.id === currentPage; });
          var subContainer = document.createElement('div');
          subContainer.className = 'erp-sidebar-submenu' + (subActive ? ' has-active' : '');

          var parent = document.createElement('div');
          parent.className = 'erp-sidebar-item erp-sidebar-submenu-parent' + (subActive ? ' active' : '');
          parent.title = item.label;
          parent.setAttribute('data-nav-id', item.id);
          parent.innerHTML =
            '<i class="bi ' + item.icon + '"></i>' +
            '<span class="erp-sidebar-item-label">' + _escapeHtml(item.label) + '</span>' +
            '<i class="bi bi-chevron-down erp-sidebar-submenu-caret"></i>';

          var subList = document.createElement('div');
          subList.className = 'erp-sidebar-submenu-list';

          allowedSubItems.forEach(function(sub) {
            var subIsActive = (sub.id === currentPage);
            var subLink = document.createElement('a');
            subLink.href = sub.href;
            subLink.className = 'erp-sidebar-subitem' + (subIsActive ? ' active' : '');
            subLink.title = sub.label;
            subLink.setAttribute('data-nav-id', sub.id);
            subLink.innerHTML = '<i class="bi ' + sub.icon + '"></i><span>' + _escapeHtml(sub.label) + '</span>';
            subList.appendChild(subLink);
          });

          parent.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            subContainer.classList.toggle('open');
          });

          subContainer.appendChild(parent);
          subContainer.appendChild(subList);
          nav.appendChild(subContainer);

        } else {
          var isActive = (item.id === currentPage);
          var link = document.createElement('a');
          link.href = item.href;
          link.className = 'erp-sidebar-item' + (isActive ? ' active' : '');
          link.title = item.label;
          link.setAttribute('data-nav-id', item.id);

          var badgeHtml = item.badgeId ? '<span class="badge bg-danger d-none" id="' + item.badgeId + '">0</span>' : '';
          link.innerHTML = '<i class="bi ' + item.icon + '"></i><span class="erp-sidebar-item-label">' + _escapeHtml(item.label) + '</span>' + badgeHtml;
          nav.appendChild(link);
        }
      });

      if (group.divider) {
        var divider = document.createElement('div');
        divider.className = 'erp-sidebar-divider';
        nav.appendChild(divider);
      }
    });

    sidebar.appendChild(nav);

    var footer = document.createElement('div');
    footer.className = 'erp-sidebar-footer';
    var version = 'v1.0.0';
    try { version = 'v' + (window.ERP_APP_VERSION || '1.0.0'); } catch(e) {}
    footer.innerHTML = '<span class="erp-sidebar-version">' + version + '</span>' +
      '<a class="erp-sidebar-credit" href="https://tinyurl.com/negosyowebph" target="_blank" rel="noopener noreferrer" title="Business portfolio">Engineered by Erwin Sister</a>';
    sidebar.appendChild(footer);

    return sidebar;
  }

  function _avatarInner(userInfo) {
    if (userInfo.avatar && /^data:image\//.test(userInfo.avatar)) {
      return '<img src="' + userInfo.avatar.replace(/"/g, '') + '" alt="">';
    }
    return _escapeHtml(userInfo.initials || '?');
  }

  // Re-draw every avatar on the page from localStorage (called after upload / sync)
  window.erpApplyAvatar = function() {
    var info = _getUserInfo();
    document.querySelectorAll('.erp-user-avatar').forEach(function(el) {
      el.innerHTML = _avatarInner(info);
    });
  };

  // Pull photo + preferences from the server once per login session
  function _syncProfileOnce() {
    try {
      if (sessionStorage.getItem('ivm_profileSynced') === '1') return;
      if (!_getUserInfo().username) return;
      sessionStorage.setItem('ivm_profileSynced', '1');
    } catch(e) { return; }
    _loadProfileScript(function() {
      if (window.erpProfile && window.erpProfile.sync) window.erpProfile.sync();
    });
  }

  // Sidebar badge on "All Requests": number of open MRIF/MRS (PENDING + PARTIAL). Warehouse only.
  function _startRequestsBadge(userRole) {
    if (userRole !== 'warehouse' || window._erpReqBadgeStarted) return;
    window._erpReqBadgeStarted = true;

    function paint(n) {
      var b = document.getElementById('allReqBadgeSidebar');
      if (!b) return;
      b.textContent = n > 99 ? '99+' : n;
      b.classList.toggle('d-none', n <= 0);
    }

    async function refresh() {
      if (document.hidden || typeof window.erpUrl !== 'function') return;
      try {
        var res = await fetch(window.erpUrl('documents') +
          '?select=doc_no&or=(doc_type.eq.MRIF,doc_type.eq.MRS)&status=in.(PENDING,PARTIAL)',
          { method: 'HEAD', cache: 'no-store',
            headers: Object.assign({}, window.erpHeaders(), { 'Prefer': 'count=exact', 'Range': '0-0' }) });
        var range = res.headers.get('content-range') || '';
        var n = parseInt(range.split('/')[1], 10);
        if (!isNaN(n)) paint(n);
      } catch (e) { /* keep the last badge value */ }
    }

    refresh();
    setInterval(refresh, 120000);
    document.addEventListener('visibilitychange', function() { if (!document.hidden) refresh(); });
    // Pages can call: window.dispatchEvent(new Event('erp-requests-changed')) after processing a request
    window.addEventListener('erp-requests-changed', refresh);
  }

  // Sidebar badge on "Edit Requests": number of PENDING edit requests. Warehouse only.
  // Red badge + highlighted row + (when the count goes UP) a toast popup and a bell sound.
  function _startEditReqBadge(userRole) {
    if (userRole !== 'warehouse' || window._erpEditReqBadgeStarted) return;
    window._erpEditReqBadgeStarted = true;

    function paint(n) {
      var b = document.getElementById('editReqBadgeSidebar');
      if (!b) return;
      b.textContent = n > 99 ? '99+' : n;
      b.classList.toggle('d-none', n <= 0);
      var item = b.closest ? b.closest('.erp-sidebar-item') : null;
      if (item) item.classList.toggle('has-unread', n > 0);
    }

    function toast(n, added) {
      var old = document.getElementById('erpEditReqToast');
      if (old) old.remove();
      var el = document.createElement('a');
      el.id = 'erpEditReqToast';
      el.href = 'edit-requests.html';
      el.className = 'erp-editreq-toast';
      el.innerHTML = '<i class="bi bi-pencil-square"></i><div><strong>' +
        (added === 1 ? 'May bagong Edit Request' : 'May ' + added + ' bagong Edit Requests') +
        '</strong><span>' + n + ' pending — i-click para i-review</span></div>' +
        '<button type="button" aria-label="Close">&times;</button>';
      el.querySelector('button').addEventListener('click', function(e) {
        e.preventDefault(); e.stopPropagation(); el.remove();
      });
      document.body.appendChild(el);
      setTimeout(function() { if (el.parentNode) el.remove(); }, 12000);
    }

    function ding() {
      if (window.erpAlerts && window.erpAlerts.play) { window.erpAlerts.play('request'); return; }
      if (document.getElementById('erpAlertsScript')) return;
      var sc = document.createElement('script');
      sc.id = 'erpAlertsScript';
      sc.src = 'notif-alerts.js';
      sc.onload = function() { if (window.erpAlerts) window.erpAlerts.play('request'); };
      document.head.appendChild(sc);
    }

    async function refresh() {
      if (document.hidden || typeof window.erpUrl !== 'function') return;
      try {
        var res = await fetch(window.erpUrl('edit_requests') + '?select=id&status=eq.PENDING',
          { method: 'HEAD', cache: 'no-store',
            headers: Object.assign({}, window.erpHeaders(), { 'Prefer': 'count=exact', 'Range': '0-0' }) });
        var n = parseInt((res.headers.get('content-range') || '').split('/')[1], 10);
        if (isNaN(n)) return;
        var prev = 0;
        try { prev = parseInt(localStorage.getItem('ivm_editReqCount'), 10) || 0; } catch (e) {}
        paint(n);
        try { localStorage.setItem('ivm_editReqCount', String(n)); } catch (e) {}
        if (n > prev) {
          // don't pop up while the warehouse is already reading the Edit Requests page
          if (!/edit-requests\.html/i.test(location.pathname)) toast(n, n - prev);
          ding();
        }
      } catch (e) { /* keep the last badge value */ }
    }

    refresh();
    setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', function() { if (!document.hidden) refresh(); });
    // edit-requests.js fires this after approve / reject / reload
    window.addEventListener('erp-edit-requests-changed', refresh);
  }

  // New-message popups + sound + sidebar badge — runs on every page
  function _startChatAlerts() {
    try { if (!localStorage.getItem('ivm_username')) return; } catch(e) { return; }
    if (window.erpChatAlerts || document.getElementById('erpChatAlertsScript')) return;
    var sc = document.createElement('script');
    sc.id = 'erpChatAlertsScript';
    sc.src = 'erp-chat-alerts.js';
    document.head.appendChild(sc);
  }

  // Online / last-seen heartbeat — runs on every page
  function _startPresence() {
    try { if (!localStorage.getItem('ivm_username')) return; } catch(e) { return; }
    if (window.erpPresence || document.getElementById('erpPresenceScript')) return;
    var sc = document.createElement('script');
    sc.id = 'erpPresenceScript';
    sc.src = 'erp-presence.js';
    document.head.appendChild(sc);
  }

  // Notes & Reminders (user menu) — loads on every page so the due-badge works
  function _loadNotesScript(cb) {
    if (window.erpNotes) { cb && cb(); return; }
    var existing = document.getElementById('erpNotesScript');
    if (existing) { if (cb) existing.addEventListener('load', cb); return; }
    var sc = document.createElement('script');
    sc.id = 'erpNotesScript';
    sc.src = 'erp-notes.js?v=3';
    sc.onload = function() { if (cb) cb(); };
    sc.onerror = function() { if (typeof erpShowToast === 'function') erpShowToast('Could not load Notes', 'warning'); };
    document.head.appendChild(sc);
  }
  function _startNotes() {
    try { if (!localStorage.getItem('ivm_username')) return; } catch(e) { return; }
    _loadNotesScript();
  }
  window.erpOpenNotes = function() {
    document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
    _loadNotesScript(function() { if (window.erpNotes) window.erpNotes.open(); });
  };

  // First-time guide (production users). Auto-starts once; replay from user menu → Quick Guide.
  function _loadTourScript(cb) {
    if (window.erpTour) { cb(); return; }
    var existing = document.getElementById('erpTourScript');
    if (existing) { existing.addEventListener('load', cb); return; }
    var sc = document.createElement('script');
    sc.id = 'erpTourScript';
    sc.src = 'erp-tour.js';
    sc.onload = cb;
    document.head.appendChild(sc);
  }

  window.erpStartTour = function(force) {
    document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
    _loadTourScript(function() { if (window.erpTour) window.erpTour.start(!!force); });
  };

  function _loadProfileScript(cb) {
    if (window.erpProfile) { cb(); return; }
    var existing = document.getElementById('erpProfileScript');
    if (existing) { existing.addEventListener('load', cb); return; }
    var sc = document.createElement('script');
    sc.id = 'erpProfileScript';
    sc.src = 'erp-profile.js';
    sc.onload = cb;
    sc.onerror = function() {
      if (typeof erpShowToast === 'function') erpShowToast('Could not load Settings', 'warning');
    };
    document.head.appendChild(sc);
  }

  // Maikling pagbati para sa Management — isang beses lang bawat login session
  function _showExecWelcome(userInfo) {
    try {
      if (sessionStorage.getItem('erp_exec_welcome') === '1') return;
      sessionStorage.setItem('erp_exec_welcome', '1');
      var h = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hour12: false })) % 24;
      var greet = h < 12 ? 'Good morning' : (h < 18 ? 'Good afternoon' : 'Good evening');
      var first = String(userInfo.fullname || '').trim().split(/\s+/)[0] || '';
      first = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
      var card = document.createElement('div');
      card.className = 'erp-exec-welcome';
      card.innerHTML = '<div class="erp-exec-welcome-gem"><i class="bi bi-gem"></i></div>' +
        '<div><div class="erp-exec-welcome-title">' + greet + (first ? ', ' + _escapeHtml(first) : '') + '</div>' +
        '<div class="erp-exec-welcome-sub">Welcome back to GEMCOR ERP. You have full access.</div></div>';
      document.body.appendChild(card);
      requestAnimationFrame(function() { card.classList.add('show'); });
      setTimeout(function() { card.classList.remove('show'); setTimeout(function() { card.remove(); }, 500); }, 5200);
    } catch (e) {}
  }

  function _buildTopbar(userInfo, currentPage) {
    var topbar = document.createElement('div');
    topbar.id = 'erpThinTopbar';
    topbar.className = 'erp-thin-topbar';
    var pageTitle = PAGE_TITLES[currentPage] || 'GEMCOR ERP';
    var customButtons = '';

    if (currentPage === 'prf-monitor') {
      customButtons +=
        '<button class="erp-btn-outline-dark" onclick="prfSyncAndRecompute()" title="Sync PO data" style="margin-right:6px;font-size:0.8rem;padding:6px 12px;">' +
          '<i class="bi bi-arrow-repeat"></i> Sync & Recompute' +
        '</button>';
    }

    topbar.innerHTML =
      '<div class="erp-thin-topbar-left">' +
        '<h1 class="erp-thin-page-title">' + _escapeHtml(pageTitle) + '</h1>' +
        '<div class="erp-search-bar" onclick="if(window.erpOpenSearch)erpOpenSearch()">' +
          '<i class="bi bi-search"></i><span>Search...</span><kbd class="erp-search-kbd">⌘K</kbd>' +
        '</div>' +
      '</div>' +
      '<div class="erp-thin-topbar-right">' +
        customButtons +
        '<div class="erp-health-dot" id="erpHealthDot" title="Checking...">' +
          '<span class="erp-health-text" id="erpHealthText">Checking...</span>' +
        '</div>' +
        '<div id="erpBellContainer"></div>' +
        '<div class="erp-user-menu" id="erpUserMenu">' +
          '<button class="erp-user-toggle" type="button" aria-label="User menu">' +
            '<div class="erp-user-avatar">' + _avatarInner(userInfo) + '</div>' +
            '<div class="erp-user-info">' +
              '<div class="erp-user-name">' + _escapeHtml(userInfo.fullname || 'User') + '</div>' +
              '<div class="erp-user-role">' + (userInfo.role === 'management' ? '<i class="bi bi-gem erp-exec-gem"></i> Executive' : _escapeHtml(typeof erpRoleLabel === 'function' ? erpRoleLabel(userInfo.role) : (userInfo.role || 'user'))) + '</div>' +
            '</div>' +
            '<i class="bi bi-chevron-down erp-user-caret"></i>' +
          '</button>' +
          '<div class="erp-user-dropdown">' +
            '<div class="erp-user-dropdown-header">' +
              '<div class="erp-user-avatar erp-user-avatar-lg">' + _avatarInner(userInfo) + '</div>' +
              '<div class="erp-user-dropdown-id">' +
              '<div class="fullname">' + _escapeHtml(userInfo.fullname || 'User') + '</div>' +
              '<div class="meta"><i class="bi bi-person-badge"></i> ' + _escapeHtml(userInfo.username || '') + (userInfo.department ? ' · ' + _escapeHtml(userInfo.department) : '') + '</div>' +
              '</div>' +
            '</div>' +
            '<button class="erp-user-dropdown-item" type="button" onclick="erpUserRefresh()"><i class="bi bi-arrow-clockwise"></i> Refresh Data</button>' +
            '<button class="erp-user-dropdown-item" type="button" onclick="erpOpenNotes()"><i class="bi bi-journal-text"></i> Notes &amp; Reminders <span class="erp-notes-badge" id="erpNotesBadge"></span></button>' +
            '<button class="erp-user-dropdown-item" type="button" onclick="erpUserSettings()"><i class="bi bi-gear"></i> Settings</button>' +
            '<button class="erp-user-dropdown-item" type="button" onclick="erpStartTour(true)"><i class="bi bi-signpost-split"></i> Quick Guide</button>' +
            '<div class="erp-user-dropdown-divider"></div>' +
            '<button class="erp-user-dropdown-item danger" type="button" onclick="erpUserLogout()"><i class="bi bi-box-arrow-right"></i> Logout</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var userMenu = topbar.querySelector('#erpUserMenu');
    if (userMenu) {
      var userToggle = userMenu.querySelector('.erp-user-toggle');
      userToggle.addEventListener('click', function(e) {
        e.stopPropagation();
        var isOpen = userMenu.classList.contains('open');
        document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
        document.querySelectorAll('#erpNotifContainer.open').forEach(function(c) { c.classList.remove('open'); });
        if (!isOpen) userMenu.classList.add('open');
      });
    }

    return topbar;
  }

  function _ensureNotifContainer() {
    var existing = document.getElementById('erpNotifContainer');
    if (existing) return existing;
    var container = document.createElement('div');
    container.id = 'erpNotifContainer';
    document.body.appendChild(container);
    return container;
  }

  async function _checkHealth() {
    var dot = document.getElementById('erpHealthDot');
    var text = document.getElementById('erpHealthText');
    if (!dot) return;
    try {
      if (typeof erpHealthCheck === 'function') {
        var result = await erpHealthCheck();
        if (result.success) {
          dot.className = 'erp-health-dot';
          dot.title = 'Connected (' + result.latency + 'ms)';
          if (text) text.textContent = 'Connected';
        } else {
          dot.className = 'erp-health-dot offline';
          dot.title = 'Offline';
          if (text) text.textContent = 'Offline';
        }
      } else {
        dot.className = 'erp-health-dot pending';
      }
    } catch (err) {
      dot.className = 'erp-health-dot offline';
    }
  }

  function _buildBackdrop() {
    var backdrop = document.createElement('div');
    backdrop.id = 'erpSidebarBackdrop';
    backdrop.className = 'erp-sidebar-backdrop';
    backdrop.addEventListener('click', function() {
      var sidebar = document.getElementById('erpSidebar');
      if (sidebar) sidebar.classList.remove('mobile-open');
      backdrop.classList.remove('show');
    });
    return backdrop;
  }

  function _buildMobileBtn() {
    var btn = document.createElement('button');
    btn.className = 'erp-mobile-menu-btn';
    btn.type = 'button';
    btn.innerHTML = '<i class="bi bi-list"></i>';
    btn.addEventListener('click', function() {
      var sidebar = document.getElementById('erpSidebar');
      var backdrop = document.getElementById('erpSidebarBackdrop');
      if (sidebar) sidebar.classList.add('mobile-open');
      if (backdrop) backdrop.classList.add('show');
    });
    return btn;
  }

  function renderNav() {
    var current = _getCurrentPage();
    var userRole = _getUserRole();
    var userInfo = _getUserInfo();

    _removeOldNav();

    if (!document.querySelector('link[href*="erp-theme.css"]')) {
      var themeCss = document.createElement('link');
      themeCss.rel = 'stylesheet';
      themeCss.href = 'erp-theme.css';
      document.head.insertBefore(themeCss, document.head.firstChild);
    }

    if (typeof window.erpToggleTheme !== 'function') {
      var themeJs = document.createElement('script');
      themeJs.src = 'erp-theme.js';
      themeJs.async = false;
      document.head.appendChild(themeJs);
    }

    if (!document.getElementById('globalSearchScript') && typeof window.erpOpenSearch !== 'function') {
      var gsScript = document.createElement('script');
      gsScript.id = 'globalSearchScript';
      gsScript.src = 'global-search.js';
      gsScript.defer = true;
      document.head.appendChild(gsScript);
    }

    // Net watch: nagbibigay ng "Maglaro muna" chip kapag offline/mabagal ang internet
    if (!window.erpNet && !document.getElementById('erpNetWatchScript')) {
      var nwScript = document.createElement('script');
      nwScript.id = 'erpNetWatchScript';
      nwScript.src = 'erp-netwatch.js';
      nwScript.defer = true;
      document.head.appendChild(nwScript);
    }

    var sidebar = _buildSidebar(userRole, current);
    var topbar = _buildTopbar(userInfo, current);
    var backdrop = _buildBackdrop();
    var mobileBtn = _buildMobileBtn();

    document.body.insertBefore(backdrop, document.body.firstChild);
    document.body.insertBefore(mobileBtn, document.body.firstChild);
    document.body.insertBefore(topbar, document.body.firstChild);
    document.body.insertBefore(sidebar, document.body.firstChild);

    _ensureNotifContainer();

    document.body.classList.add('erp-has-sidebar');
    if (_isCollapsed()) document.body.classList.add('erp-sidebar-collapsed');

    // Management (may-ari): premium na itsura — gold accent, "Executive" tag at maikling pagbati
    if (userRole === 'management') {
      document.body.classList.add('erp-role-management');
      var bsub = sidebar.querySelector('.erp-sidebar-brand-sub');
      if (bsub) bsub.textContent = 'Executive Suite';
      setTimeout(function() { _showExecWelcome(userInfo); }, 900);
    }

    if (typeof initNotifications === 'function') {
      setTimeout(function() { try { initNotifications(); } catch(e) {} }, 100);
    }

    setTimeout(_checkHealth, 500);
    setTimeout(_syncProfileOnce, 800);
    setTimeout(_startChatAlerts, 1200);
    setTimeout(_startPresence, 1500);
    setTimeout(_startNotes, 1800);
    setTimeout(function() { _startRequestsBadge(userRole); }, 1500);
    setTimeout(function() { _startEditReqBadge(userRole); }, 1600);
    if (userRole === 'production') setTimeout(function() { window.erpStartTour(false); }, 1600);
  }

  document.addEventListener('click', function(e) {
    if (!e.target.closest('.erp-user-menu')) {
      document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
    }
    if (!e.target.closest('#erpNotifContainer') && !e.target.closest('#erpBellContainer')) {
      document.querySelectorAll('#erpNotifContainer.open').forEach(function(c) { c.classList.remove('open'); });
    }
  });

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
      document.querySelectorAll('#erpNotifContainer.open').forEach(function(c) { c.classList.remove('open'); });
      var sidebar = document.getElementById('erpSidebar');
      var backdrop = document.getElementById('erpSidebarBackdrop');
      if (sidebar) sidebar.classList.remove('mobile-open');
      if (backdrop) backdrop.classList.remove('show');
    }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (typeof window.erpOpenSearch === 'function') window.erpOpenSearch();
    }
  });

  window.erpUserLogout = function() {
    if (!confirm('Logout ' + _getUserInfo().fullname + '?')) return;
    try { if (window.erpPresence) window.erpPresence.goOffline(); } catch(e) {}
    try {
      var keysToRemove = ['ivm_username', 'ivm_userFullname', 'ivm_userRole', 'ivm_allowedRoles', 'ivm_requestorName', 'ivm_userDepartment', 'ivm_chatUnread', 'ivm_editReqCount', 'ivm_isAdmin', 'ivm_avatar'];
      keysToRemove.forEach(function(k) { localStorage.removeItem(k); });
      sessionStorage.clear();
    } catch(e) {}
    window.location.href = 'login.html';
  };

  window.erpUserRefresh = function() {
    if (typeof erpClearCache === 'function') erpClearCache();
    if (typeof erpClearInventoryCache === 'function') erpClearInventoryCache();
    location.reload();
  };

  window.erpUserSettings = function() {
    document.querySelectorAll('.erp-user-menu.open').forEach(function(m) { m.classList.remove('open'); });
    _loadProfileScript(function() {
      if (window.erpProfile) window.erpProfile.open();
    });
  };

  // "Report a problem / Request" tab + form — available on every page that has the nav (see erp-report.js, tickets.sql)
  (function loadReportWidget() {
    try {
      if (window.ErpReport || document.querySelector('script[src*="erp-report.js"]')) return;
      var s = document.createElement('script'); s.src = 'erp-report.js'; s.defer = true;
      document.head.appendChild(s);
    } catch (e) {}
  })();

  window.erpRenderNav = renderNav;
  window.erpNavState = {
    isCollapsed: _isCollapsed,
    setCollapsed: _setCollapsed,
    getCurrentPage: _getCurrentPage,
    getUserInfo: _getUserInfo,
    getNavGroups: function() { return NAV_GROUPS; },
    getPageTitles: function() { return PAGE_TITLES; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderNav);
  } else {
    renderNav();
  }

  console.log('✅ erp-nav.js v8.6 loaded (Settings + profile photo)');
})();
