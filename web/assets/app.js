// Mô House Calendar — phần dùng chung: kết nối Supabase, nhận diện người xem, tiện ích.
//
// Khác Mô Hub một điểm quan trọng: trang này KHÔNG chặn người lạ. Ai có link cũng xem
// được lịch trống/bận (đọc 3 view công khai). Nội dung "nở ra" dần theo quyền.
//
// Phiên đăng nhập: cùng origin với Mô Hub (duykennguyen.github.io) nên supabase-js đọc
// đúng khóa `sb-<ref>-auth-token` trong localStorage. Vì vậy KHÔNG được đổi storageKey,
// và phải giữ nguyên SUPABASE_URL + publishable key như Mô Hub.
(function () {
  const C = window.MO_CONFIG;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  // ---------- Ngày tháng (múi giờ nghiệp vụ Asia/Ho_Chi_Minh) ----------
  const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const d2iso = (d) => d.toISOString().slice(0, 10);
  const iso2d = (s) => new Date(s + "T00:00:00Z");
  const themNgay = (s, n) => d2iso(new Date(iso2d(s).getTime() + n * 86400e3));
  const themThang = (s, n) => {
    const d = iso2d(s), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    const cuoi = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();   // ngày cuối của tháng đích
    return d2iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), cuoi))));
  };
  const dauThang = (s) => s.slice(0, 8) + "01";
  const soNgay = (a, b) => Math.round((iso2d(b) - iso2d(a)) / 86400e3);
  const soThang = (a, b) => {
    const x = iso2d(a), y = iso2d(b);
    return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + (y.getUTCMonth() - x.getUTCMonth());
  };
  const ngayTrongThang = (s) => new Date(Date.UTC(iso2d(s).getUTCFullYear(), iso2d(s).getUTCMonth() + 1, 0)).getUTCDate();
  const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
  const ddmmyy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
  const nhanThang = (iso) => `T${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`;
  const when = (ts) => new Date(ts).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

  // ---------- Số & tiền ----------
  const tien = (n) => (n === null || n === undefined || n === "") ? "—" : Math.round(Number(n)).toLocaleString("vi-VN") + " đ";
  const soTu = (v) => { const n = String(v ?? "").replace(/\D/g, ""); return n ? Number(n) : null; };
  const phanTram = (n) => (n === null || !isFinite(n)) ? "—" : (n * 100).toFixed(1).replace(".", ",") + "%";

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("Đã chép link"); }
    catch { prompt("Chép link này:", text); }
  }

  // ---------- Xuất CSV (mở được bằng Excel, giữ dấu tiếng Việt) ----------
  function xuatCsv(tenFile, hang) {
    const o = (v) => {
      const s = String(v ?? "");
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const noiDung = "﻿" + hang.map((r) => r.map(o).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([noiDung], { type: "text/csv;charset=utf-8" }));
    a.download = tenFile.endsWith(".csv") ? tenFile : tenFile + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Đã tải file CSV");
  }

  // ---------- Đăng nhập ----------
  const veTrang = () => location.origin + location.pathname;

  function hopThoaiDangNhap() {
    let d = $("#dlgVao");
    if (!d) {
      d = document.createElement("dialog");
      d.id = "dlgVao";
      d.innerHTML = `
        <div class="dau"><h3>Đăng nhập</h3><button class="btn chu" data-close>Đóng</button></div>
        <div class="than">
          <p class="muted">Đăng nhập để xem tên khách, giá và báo cáo. Ai đã đăng nhập ở Mô Hub
            trên máy này thì vào thẳng, không phải làm gì thêm.</p>
          <button class="btn chinh" id="vaoGoogle">Tiếp tục bằng Google</button>
          <p class="muted">Lần đầu dùng hệ thống? Đăng ký ở Mô Hub rồi quay lại đây —
            quản trị viên duyệt một lần là dùng được cả hai trang.</p>
          <p><a href="${esc(C.HUB_URL)}">Mở Mô Hub để đăng ký →</a></p>
          <p class="muted" id="vaoMsg"></p>
        </div>`;
      document.body.appendChild(d);
      $("[data-close]", d).onclick = () => d.close();
      $("#vaoGoogle", d).onclick = async () => {
        $("#vaoGoogle").disabled = true;
        const { error } = await sb.auth.signInWithOAuth({
          provider: "google", options: { redirectTo: veTrang() },
        });
        if (error) {
          $("#vaoMsg").textContent = "Không mở được Google: " + error.message +
            " — thử đăng nhập ở Mô Hub rồi quay lại trang này.";
          $("#vaoGoogle").disabled = false;
        }
      };
    }
    d.showModal();
  }

  // ---------- Nhận diện người xem ----------
  // Trả về đối tượng `me` cho mọi trang. Người lạ vẫn có `me`, với role = "anon".
  async function nhanDien() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return { role: "anon", congKhai: true };

    let { data: p } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    if (!p) {  // trigger tạo hồ sơ có độ trễ nhỏ ở lần đăng nhập đầu
      await new Promise((r) => setTimeout(r, 1200));
      ({ data: p } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle());
    }
    if (!p) return { role: "anon", congKhai: true, email: session.user.email, loiHoSo: true };
    if (p.status !== "approved") {
      return { role: "anon", congKhai: true, email: p.email, choDuyet: p.status === "pending", biTuChoi: p.status === "rejected" };
    }
    // staff không truy cập phần đặt phòng (tài liệu mục 3.2) → xem như người có link
    const congKhai = !["admin", "manager", "viewer"].includes(p.role);
    return {
      ...p, congKhai,
      canView: !congKhai,
      canBook: ["admin", "manager"].includes(p.role),
      isAdmin: p.role === "admin",
    };
  }

  const TEN_VAI = { admin: "Quản trị", manager: "Quản lý", staff: "Nhân viên", viewer: "Chỉ xem" };

  function veDauTrang(me) {
    const w = $("#who");
    if (!w) return;
    if (me.role === "anon") {
      w.innerHTML = `<button class="btn nho" id="nutVao">Đăng nhập</button>`;
      $("#nutVao").onclick = hopThoaiDangNhap;
    } else {
      w.innerHTML = `${esc(me.full_name || me.email)} · ${TEN_VAI[me.role] || me.role}
        <button class="btn chu" id="nutRa">Đăng xuất</button>`;
      $("#nutRa").onclick = () => sb.auth.signOut().then(() => location.reload());
    }
    // Chỉ hiện mục điều hướng mà người này vào được
    $$("[data-can]").forEach((el) => {
      const can = el.dataset.can;
      const duoc = can === "xem" ? me.canView : can === "dat" ? me.canBook : me.isAdmin;
      el.classList.toggle("hide", !duoc);
    });
    const dai = $("#daiTrangThai");
    if (dai && me.choDuyet) {
      dai.classList.remove("hide");
      // Màn hình gửi yêu cầu duyệt (ghi tên → báo quản trị viên) nằm bên Mô Hub,
      // nên phải nói rõ sang đó làm gì, không thì người mới ngồi chờ vô ích.
      dai.innerHTML = `<b>Đang chờ duyệt.</b> Tài khoản ${esc(me.email)} đã đăng ký nhưng chưa được cấp quyền.
        Mở Mô Hub, ghi tên rồi bấm <b>Gửi yêu cầu duyệt</b> để báo quản trị viên.
        Trong lúc chờ, bạn vẫn xem được lịch trống như khách.
        <a class="btn nho" href="${esc(C.HUB_URL)}">Mở Mô Hub</a>`;
    } else if (dai && me.biTuChoi) {
      dai.classList.remove("hide");
      dai.innerHTML = `<b>Tài khoản chưa được cấp quyền.</b> Liên hệ quản trị viên nếu bạn cần xem chi tiết.`;
    }
  }

  // Khởi động một trang. `canQuyen`: null (ai cũng vào) | "xem" | "dat" | "admin".
  async function khoiDong(canQuyen, xong) {
    const me = await nhanDien();
    veDauTrang(me);
    const duoc = !canQuyen
      || (canQuyen === "xem" && me.canView)
      || (canQuyen === "dat" && me.canBook)
      || (canQuyen === "admin" && me.isAdmin);
    // Lịch công khai đang tạm khóa: người chưa đăng nhập / chưa được duyệt không xem lịch
    if (!canQuyen && me.congKhai && !C.LICH_CONG_KHAI) {
      $("#noiDung").innerHTML = `<div class="trong">
        <h2>Lịch đặt phòng đang tạm khóa</h2>
        <p class="muted">${me.choDuyet
          ? `Tài khoản ${esc(me.email)} đang chờ quản trị viên duyệt. Mở Mô Hub, ghi tên rồi bấm <b>Gửi yêu cầu duyệt</b>.`
          : me.email
            ? "Tài khoản của bạn chưa được cấp quyền xem lịch. Liên hệ quản trị viên nếu cần."
            : "Lịch chỉ dành cho thành viên Mô. Đăng nhập để xem."}</p>
        <p>${!me.email ? `<button class="btn chinh" id="vaoNgay">Đăng nhập</button>` : ""}
           ${me.choDuyet ? `<a class="btn" href="${esc(C.HUB_URL)}">Mở Mô Hub</a>` : ""}</p>
      </div>`;
      const b = $("#vaoNgay"); if (b) b.onclick = hopThoaiDangNhap;
      return;
    }
    if (!duoc) {
      const ten = { xem: "thành viên đã được duyệt", dat: "quản trị viên và quản lý", admin: "quản trị viên" }[canQuyen];
      $("#noiDung").innerHTML = `<div class="trong">
        <h2>Mục này dành cho ${ten}</h2>
        <p class="muted">${me.role === "anon" && !me.email
          ? "Đăng nhập để xem, hoặc quay lại trang lịch công khai."
          : "Tài khoản của bạn chưa được cấp quyền xem mục này."}</p>
        <p><a class="btn chinh" href="index.html">Về trang lịch</a>
           ${me.role === "anon" && !me.email ? `<button class="btn" id="vaoNgay">Đăng nhập</button>` : ""}</p>
      </div>`;
      const b = $("#vaoNgay"); if (b) b.onclick = hopThoaiDangNhap;
      return;
    }
    xong(me);
  }


  // ---------- Nhãn dùng chung ----------
  const TRANG_THAI = { giu_cho: "Giữ chỗ", da_coc: "Đã cọc", dang_o: "Đang ở",
                       ket_thuc: "Đã kết thúc", huy: "Đã hủy", ban: "Đã có khách" };
  const KENH = { truc_tiep: "Trực tiếp", moi_gioi: "Môi giới", airbnb: "Airbnb",
                 booking: "Booking.com", agoda: "Agoda", khac: "Khác" };
  // Cọc ở Mô là tiền khách TRẢ TRƯỚC, trừ thẳng vào tiền phòng — không hoàn lại.
  // Giá trị `da_hoan` chỉ còn để đọc dữ liệu cũ, không cho chọn mới nữa.
  const COC = { chua_nhan: "Chưa trả trước", da_nhan: "Đã trả trước",
                khau_tru: "Đã trừ vào tiền phòng", da_hoan: "Đã hoàn (không còn dùng)" };
  const LOAI_TIEN = { tien_thue: "Tiền thuê", tien_coc: "Tiền trả trước",
                      dien_nuoc: "Điện nước", phi_khac: "Phí khác", hoan_coc: "Hoàn cọc" };

  // Kênh OTA: nền tảng thu tiền của khách rồi chuyển khoản thẳng cho Mô.
  // Không có khoản trả trước và không thu gì lúc khách nhận phòng.
  const KENH_OTA = ["airbnb", "booking", "agoda"];
  const laOTA = (kenh) => KENH_OTA.includes(kenh);
  // Số còn phải thu khi khách nhận phòng
  const conThu = (b) => laOTA(b.channel) ? 0
    : Math.max(0, tongTienPhong(b) - (b.deposit_amount ?? 0));

  // ---------- Tiền phòng của cả kỳ ở ----------
  // `bookings.rent_amount` là giá MỘT THÁNG khi khách thuê tháng, còn khách thuê đêm
  // và kênh OTA là tổng tiền cả kỳ. Muốn ra tổng thì luôn gọi tongTienPhong().
  const laGiaThang = (b) => b.term_type === "dai_han" && !laOTA(b.channel);

  // Độ dài kỳ ở để nhân với đơn giá: { so: 1.5, chu: "1 tháng 15 ngày" }.
  // Ngày lẻ tính theo số ngày của tháng đang dở; thuê tháng mà ở chưa đủ tháng tính tròn 1 tháng.
  function kyThue(b) {
    if (!b.start_date || !b.end_date || b.end_date <= b.start_date) return { so: 0, chu: "—" };
    if (b.term_type !== "dai_han") {
      const n = soNgay(b.start_date, b.end_date);
      return { so: n, chu: n + " đêm" };
    }
    let k = 0;
    while (themThang(b.start_date, k + 1) <= b.end_date) k++;
    if (!k) return { so: 1, chu: "1 tháng" };
    const moc = themThang(b.start_date, k), le = soNgay(moc, b.end_date);
    return { so: k + le / soNgay(moc, themThang(b.start_date, k + 1)),
             chu: k + " tháng" + (le ? ` ${le} ngày` : "") };
  }

  function tongTienPhong(b) {
    const gia = b.rent_amount ?? 0;
    if (!laGiaThang(b)) return gia;
    const { so } = kyThue(b);
    // Có ngày lẻ thì làm tròn tới nghìn đồng
    return Number.isInteger(so) ? gia * so : Math.round(gia * so / 1000) * 1000;
  }

  // ---------- Xuất Excel ----------
  // Thư viện SheetJS chỉ tải khi người dùng bấm xuất, để trang lịch vẫn nhẹ.
  let _tai;
  function napXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!_tai) _tai = new Promise((xong, hong) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      s.onload = () => xong(window.XLSX);
      s.onerror = () => { _tai = null; hong(new Error("Không tải được thư viện Excel")); };
      document.head.appendChild(s);
    });
    return _tai;
  }

  // Ngày ISO -> số sê-ri của Excel, để công thức trừ ngày ra số đêm chạy được
  const serial = (iso) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 86400000);
  const DINH_DANG = { tien: '#,##0" đ"', ngay: "dd/mm/yyyy", phanTram: "0.0%", so: "#,##0" };

  // Một ô có thể là: số, chuỗi, hoặc { f: "công thức" } / { v, z } để chỉ định định dạng
  function taoSheet(XLSX, aoa, cot) {
    const ws = {};
    let soCot = 0;
    aoa.forEach((hang, r) => {
      soCot = Math.max(soCot, hang.length);
      hang.forEach((o, c) => {
        if (o === null || o === undefined || o === "") return;
        const dia = XLSX.utils.encode_cell({ r, c });
        if (typeof o === "object") {
          // Ô công thức PHẢI kèm giá trị đã tính sẵn, nếu không SheetJS bỏ qua cả ô.
          // Excel hiện ngay giá trị này và tính lại khi người dùng sửa số.
          ws[dia] = o.f
            ? { t: "n", f: o.f, v: Number(o.v) || 0, z: o.z }
            : { t: typeof o.v === "number" ? "n" : "s", v: o.v, z: o.z };
        } else if (typeof o === "number") ws[dia] = { t: "n", v: o, z: DINH_DANG.so };
        else ws[dia] = { t: "s", v: String(o) };
      });
    });
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, aoa.length - 1), c: Math.max(0, soCot - 1) } });
    if (cot) ws["!cols"] = cot.map((w) => ({ wch: w }));
    return ws;
  }

  async function xuatExcel(tenFile, cacSheet) {
    let XLSX;
    try { XLSX = await napXLSX(); }
    catch (e) { return toast("Không tải được thư viện Excel. Kiểm tra mạng rồi thử lại."); }
    const wb = XLSX.utils.book_new();
    cacSheet.forEach((s) => XLSX.utils.book_append_sheet(wb, taoSheet(XLSX, s.hang, s.cot), s.ten.slice(0, 31)));
    XLSX.writeFile(wb, tenFile.endsWith(".xlsx") ? tenFile : tenFile + ".xlsx");
    toast("Đã tải file Excel");
  }


  // ---------- Sổ sách: thu khác & chi phí ----------
  const LOAI_THU_KHAC = { dien_nuoc: "Điện nước", dich_vu: "Dịch vụ", khac: "Khác" };
  const PHAN_LOAI_CHI = {
    quan_ly_chung: "Quản lý chung hàng tháng",
    mua_tai_san: "Mua sắm",
    sua_chua: "Sửa chữa",
    dien_nuoc: "Điện nước + kĩ thuật",
    giat_ui: "Giặt ủi",
    luong: "Lương",
    hoa_hong: "Hoa hồng",
    khac: "Khác",
  };

  // ---------- Nhớ bộ lọc giữa các lần mở trang ----------
  // Mỗi trang một khóa riêng. Hỏng localStorage (chế độ ẩn danh, chặn cookie)
  // thì im lặng bỏ qua, trang vẫn chạy với bộ lọc mặc định.
  const khoaLoc = (trang) => "mo_loc_" + trang;
  function luuLoc(trang, obj) {
    try { localStorage.setItem(khoaLoc(trang), JSON.stringify(obj)); } catch { /* bỏ qua */ }
  }
  function docLoc(trang) {
    try { return JSON.parse(localStorage.getItem(khoaLoc(trang))) || {}; } catch { return {}; }
  }
  // Gắn vào một nhóm ô lọc: đọc lại giá trị cũ khi mở trang, ghi lại mỗi lần đổi.
  // `macDinh` là giá trị dùng khi chưa từng lọc lần nào.
  function noiLoc(trang, o, macDinh, khiDoi) {
    const cu = docLoc(trang);
    Object.entries(o).forEach(([ten, el]) => {
      const v = cu[ten] !== undefined && cu[ten] !== null ? cu[ten] : macDinh[ten];
      if (v !== undefined && v !== null) el.value = v;
    });
    const ghi = () => luuLoc(trang, Object.fromEntries(Object.entries(o).map(([k, el]) => [k, el.value])));
    Object.values(o).forEach((el) => el.addEventListener("change", () => { ghi(); khiDoi && khiDoi(); }));
    ghi();
  }

  // Khoảng ngày của tháng đang chạy, theo quy ước [từ, đến) như mọi chỗ khác
  const dauThangNay = () => dauThang(vnToday());
  const sauThangNay = () => themThang(dauThang(vnToday()), 1);


  // ---------- Thanh toán ----------
  const HINH_THUC = { tien_mat: "Tiền mặt", chuyen_khoan: "Chuyển khoản",
                      the: "Thẻ", nen_tang: "Nền tảng thu hộ", khac: "Khác" };
  // Cọc bảo đảm KHÁC tiền trả trước: không phải doanh thu, cuối kỳ trừ phát sinh
  // rồi hoàn lại cho khách.
  const TT_COC = { chua_thu: "Chưa thu", dang_giu: "Đang giữ",
                   da_hoan: "Đã hoàn lại khách", khau_tru: "Đã trừ phát sinh" };

  // Một chỗ duy nhất tính tình trạng thanh toán của một lượt thuê, để màn hình
  // chi tiết, báo cáo và file Excel không bao giờ ra số khác nhau.
  //   thu  = các dòng trong bảng payments của lượt này
  //   dvu  = các dòng other_income gắn booking_id của lượt này
  // Khoản khách trả trước nằm ở chính bảng bookings (deposit_amount) chứ không
  // phải trong payments — đếm đúng một lần ở đây, đừng nhập lại thành khoản thu.
  function tinhThanhToan(b, thu = [], dvu = []) {
    const ota = laOTA(b.channel);
    const mienPhi = !!b.is_free;
    const tienDvu = (dvu || []).reduce((s, d) => s + (d.amount ?? 0), 0);
    const tienPhong = mienPhi ? 0 : tongTienPhong(b);
    const tongPhaiThu = tienPhong + tienDvu;
    const traTruoc = ["da_nhan", "khau_tru"].includes(b.deposit_status) ? (b.deposit_amount ?? 0) : 0;
    const thuCacKy = (thu || []).reduce((s, t) => s + (t.amount_paid ?? 0), 0);
    // Kênh OTA: nền tảng thu hộ phần TIỀN PHÒNG. Dịch vụ phát sinh vẫn phải thu
    // trực tiếp của khách nên không gộp vào đây.
    const daThu = (ota ? tienPhong : 0) + traTruoc + thuCacKy;
    const conPhaiThu = Math.max(0, tongPhaiThu - daThu);
    // Cọc bảo đảm nằm ngoài hóa đơn: không cộng vào đã thu, không phải doanh thu
    const cocBaoDam = b.security_deposit ?? 0;
    const dangGiuCoc = b.security_deposit_status === "dang_giu" ? cocBaoDam : 0;
    return {
      ota, mienPhi, tienPhong, tienDvu, tongPhaiThu, traTruoc, thuCacKy, daThu, conPhaiThu,
      cocBaoDam, dangGiuCoc,
      chuaGhiTien: !mienPhi && tongPhaiThu === 0,
      xong: conPhaiThu === 0 && (tongPhaiThu > 0 || mienPhi),
    };
  }

  // Nhãn ngắn dùng chung cho cả lịch lẫn báo cáo
  function nhanThanhToan(t) {
    if (t.conPhaiThu > 0) return { lop: "con", chu: "Còn phải thu " + tien(t.conPhaiThu) };
    if (t.mienPhi) return { lop: "mien", chu: "Miễn phí tiền phòng" };
    if (t.ota) return { lop: "ota", chu: "Nền tảng đã thu của khách" };
    if (t.chuaGhiTien) return { lop: "chua", chu: "Chưa ghi tiền phòng" };
    return { lop: "xong", chu: "Đã thanh toán xong" };
  }

  // Nhãn ngắn của loại căn để hiện ở góc phải cột tên căn trên lịch
  function nhanLoaiCan(u) {
    if (u.unit_type === "phong") return "Phòng";
    if (u.bedrooms) return u.bedrooms + "PN";
    const m = { nguyen_can: "Nguyên căn", studio: "Studio", penthouse: "Penthouse" };
    return m[u.unit_type] || "";
  }

  window.Mo = {
    sb, C, esc, $, $$, toast, copy, xuatCsv, khoiDong, hopThoaiDangNhap,
    vnToday, d2iso, iso2d, themNgay, themThang, dauThang, soNgay, soThang, ngayTrongThang,
    ddmm, ddmmyy, nhanThang, when, tien, soTu, phanTram,
    TEN_VAI, TRANG_THAI, KENH, COC, LOAI_TIEN, KENH_OTA, laOTA, conThu,
    laGiaThang, kyThue, tongTienPhong,
    xuatExcel, serial, DINH_DANG,
    LOAI_THU_KHAC, PHAN_LOAI_CHI, luuLoc, docLoc, noiLoc, dauThangNay, sauThangNay,
    HINH_THUC, TT_COC, tinhThanhToan, nhanThanhToan, nhanLoaiCan,
  };
})();
