
/* ==========================================
   ZIPPPTO NIGHT OWL - MAIN JAVASCRIPT
   Dataset: zippto_night_owl_v1.1.zip
========================================== */

let orders = [];
let customers = [];
let stores = [];
let riders = [];
let assignments = [];
let riderCosts = {};
let costSheet = {};

let nightChart = null;
let cityChart = null;

const LAUNCH_DATE = Date.UTC(2026, 8, 27, 18, 30, 0);

const CITY_NAMES = {
    bengaluru: "Bengaluru",
    bangalore: "Bengaluru",
    mumbai: "Mumbai",
    gurugram: "Gurugram",
    gurgaon: "Gurugram",
    hyderabad: "Hyderabad"
};

const number = value => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};

const money = value =>
    "₹" + number(value).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

const percent = value =>
    number(value).toFixed(2) + "%";

function setStatus(message, error = false) {
    const el = document.getElementById("uploadStatus");

    if (el) {
        el.textContent = message;
        el.style.color = error ? "#c0392b" : "#21966d";
    }
}

function normalizeCity(city) {
    const key = String(city || "")
        .trim()
        .toLowerCase();

    return CITY_NAMES[key] ||
        key.charAt(0).toUpperCase() + key.slice(1);
}

function parseBoolean(value) {
    return ["true", "1", "yes", "y"].includes(
        String(value).trim().toLowerCase()
    );
}

/* ==========================================
   TIMESTAMP CONVERSION
   UTC timestamps -> IST
   Timestamps without zone -> assumed IST
========================================== */

function parseTimestamp(value) {
    if (!value) return null;

    const str = String(value).trim();

    const match = str.match(
        /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i
    );

    if (!match) return null;

    const [, y, mo, d, h, mi, s, fraction, zone] = match;

    const ms = Number(("0." + (fraction || "0")) * 1000);

    const year = Number(y);
    const month = Number(mo) - 1;
    const day = Number(d);
    const hour = Number(h);
    const minute = Number(mi);
    const second = Number(s);

    let timestamp;

    if (zone) {
        if (zone.toUpperCase() === "Z") {
            timestamp = Date.UTC(
                year, month, day, hour, minute, second, ms
            );
        } else {
            const sign = zone[0] === "+" ? 1 : -1;
            const digits = zone.slice(1).replace(":", "");
            const offset =
                sign * (Number(digits.slice(0, 2)) * 60 +
                Number(digits.slice(2, 4)));

            timestamp = Date.UTC(
                year, month, day, hour, minute, second, ms
            ) - offset * 60000;
        }
    } else {
        // Dataset's unzoned timestamps are treated as IST.
        timestamp = Date.UTC(
            year, month, day, hour, minute, second, ms
        ) - 330 * 60000;
    }

    return {
        timestamp,
        utcStamped: zone?.toUpperCase() === "Z",
        istDate: new Date(timestamp + 330 * 60000)
    };
}

function getISTHour(timestamp) {
    return new Date(timestamp + 330 * 60000).getUTCHours();
}

function getISTDate(timestamp) {
    return new Date(timestamp + 330 * 60000)
        .toISOString().slice(0, 10);
}

function isNight(order) {
    const hour = getISTHour(order.timestamp);
    return hour >= 0 && hour < 4;
}

function isSinceLaunch(order) {
    return order.timestamp >= LAUNCH_DATE;
}

/* ==========================================
   ZIP FILE READER
========================================== */

async function readCSV(zip, filename) {
    const file = Object.values(zip.files).find(
        entry =>
            !entry.dir &&
            entry.name.split("/").pop().toLowerCase() ===
            filename.toLowerCase()
    );

    if (!file) {
        throw new Error("Missing dataset file: " + filename);
    }

    const content = await file.async("string");

    const result = Papa.parse(content, {
        header: true,
        skipEmptyLines: true,
        transformHeader: h => h.trim()
    });

    if (result.errors.length) {
        console.warn(filename, result.errors.slice(0, 5));
    }

    return result.data;
}

async function readJSON(zip, filename) {
    const file = Object.values(zip.files).find(
        entry =>
            !entry.dir &&
            entry.name.split("/").pop().toLowerCase() ===
            filename.toLowerCase()
    );

    if (!file) {
        throw new Error("Missing dataset file: " + filename);
    }

    return JSON.parse(await file.async("string"));
}

/* ==========================================
   UPLOAD DATASET
========================================== */

async function uploadDataset() {
    const input = document.getElementById("zipFile");
    const file = input?.files?.[0];

    if (!file) {
        alert("Please select the ZIP dataset first.");
        return;
    }

    if (!file.name.toLowerCase().endsWith(".zip")) {
        alert("Please upload a ZIP file.");
        return;
    }

    if (typeof JSZip === "undefined" ||
        typeof Papa === "undefined") {
        setStatus("Required libraries are not loaded. Check internet connection.", true);
        return;
    }

    const button = document.querySelector(
        ".upload-box button"
    );

    if (button) button.disabled = true;

    try {
        setStatus("Reading ZIP file...");

        const zip = await JSZip.loadAsync(file);

        setStatus("Loading orders.csv...");
        const rawOrders = await readCSV(zip, "orders.csv");

        setStatus("Loading customer and store data...");

        customers = await readCSV(zip, "customers.csv");
        stores = await readCSV(zip, "stores.csv");
        riders = await readCSV(zip, "riders.csv");

        assignments = await readCSV(
            zip, "experiment_assignment.csv"
        );

        setStatus("Loading cost information...");

        const riderData = await readCSV(
            zip, "cost_rider_by_hour.csv"
        );

        costSheet = await readJSON(
            zip, "cost_sheet.json"
        );

        riderCosts = {};

        riderData.forEach(row => {
            riderCosts[number(row.hour)] =
                number(row.rider_cost_per_order);
        });

        setStatus("Cleaning and processing " +
            rawOrders.length.toLocaleString("en-IN") +
            " raw rows...");

        processOrders(rawOrders);

        setStatus("Calculating business metrics...");

        calculateMetrics();

        updateDashboard();

        generateReport();

        setStatus(
            "Dataset successfully uploaded! " +
            orders.length.toLocaleString("en-IN") +
            " cleaned delivered orders."
        );

    } catch (error) {
        console.error("Dataset upload error:", error);

        setStatus("Upload failed: " + error.message, true);

        alert("Dataset Error: " + error.message);

    } finally {
        if (button) button.disabled = false;
    }
}

/* ==========================================
   DATA CLEANING
========================================== */

let cleaningStats = {
    rawRows: 0,
    duplicates: 0,
    utcRows: 0,
    testRows: 0,
    invalidDates: 0,
    refundRows: 0
};

let refundByOrder = {};

function processOrders(rawRows) {
    cleaningStats = {
        rawRows: rawRows.length,
        duplicates: 0,
        utcRows: 0,
        testRows: 0,
        invalidDates: 0,
        refundRows: 0
    };

    const unique = new Map();
    refundByOrder = {};

    // Remove duplicate order IDs.
    rawRows.forEach(row => {
        const id = String(row.order_id || "").trim();

        if (!id) return;

        if (unique.has(id)) {
            cleaningStats.duplicates++;
        } else {
            unique.set(id, row);
        }
    });

    const cleanRows = [];

    unique.forEach(row => {
        const parsed = parseTimestamp(row.created_at);

        if (!parsed) {
            cleaningStats.invalidDates++;
            return;
        }

        if (parsed.utcStamped) {
            cleaningStats.utcRows++;
        }

        if (parseBoolean(row.is_test)) {
            cleaningStats.testRows++;
            return;
        }

        const status = String(row.status || "")
            .trim().toUpperCase();

        const id = String(row.order_id).trim();

        // Refund rows are separate negative records.
        if (status === "REFUNDED" || number(row.gmv) < 0) {
            cleaningStats.refundRows++;

            const originalId = id.replace(/-R$/i, "");

            refundByOrder[originalId] =
                (refundByOrder[originalId] || 0) +
                Math.abs(number(row.gmv));

            return;
        }

        if (status !== "DELIVERED") return;

        cleanRows.push({
            order_id: id,
            customer_id: String(row.customer_id || "").trim(),
            store_id: String(row.store_id || "").trim(),
            rider_id: String(row.rider_id || "").trim(),
            city: normalizeCity(row.city),
            timestamp: parsed.timestamp,
            hour: getISTHour(parsed.timestamp),
            date: getISTDate(parsed.timestamp),
            gmv: number(row.gmv),
            discount: number(row.discount),
            delivery_fee: number(row.delivery_fee),
            promised: number(row.promised_minutes),
            delivered: number(row.delivered_minutes),
            refund: 0,
            isNight: false
        });
    });

    orders = cleanRows;

    // Attach refund amounts to the original order.
    orders.forEach(order => {
        order.refund = refundByOrder[order.order_id] || 0;
        order.isNight = isNight(order);
    });

    // Update cleaning cards.
    setText("rawRows", cleaningStats.rawRows);
    setText("duplicates", cleaningStats.duplicates);
    setText("utcRows", cleaningStats.utcRows);
    setText("testRows", cleaningStats.testRows);

    populateCityFilter();

    console.log("Cleaning summary:", cleaningStats);
    console.log("Cleaned delivered orders:", orders.length);
}

/* ==========================================
   GENERAL HELPERS
========================================== */

function setText(id, value) {
    const el = document.getElementById(id);

    if (el) {
        el.textContent = value;
    }
}

function sinceLaunchOrders() {
    return orders.filter(isSinceLaunch);
}

function average(array, callback) {
    if (!array.length) return 0;

    return array.reduce(
        (sum, item) => sum + callback(item), 0
    ) / array.length;
}

function populateCityFilter() {
    const select = document.getElementById("cityFilter");

    if (!select) return;

    const current = select.value || "All";

    const cities = [...new Set(
        orders.map(o => o.city)
    )].sort();

    select.innerHTML = '<option value="All">All Cities</option>';

    cities.forEach(city => {
        const option = document.createElement("option");
        option.value = city;
        option.textContent = city;
        select.appendChild(option);
    });

    select.value = cities.includes(current) ? current : "All";
}

/* ==========================================
   CONTRIBUTION MARGIN
========================================== */

function calculateMargins(data) {
    const launch = data.filter(isSinceLaunch);

    const storeMap = new Map(
        stores.map(s => [
            s.store_id,
            {
                city: normalizeCity(s.city),
                nightEnabled: parseBoolean(s.night_enabled)
            }
        ])
    );

    const storeNightCounts = {};

    launch.forEach(order => {
        if (!order.isNight) return;

        const store = storeMap.get(order.store_id);

        if (!store || !store.nightEnabled) return;

        const key = order.store_id + "|" + order.date;

        storeNightCounts[key] =
            (storeNightCounts[key] || 0) + 1;
    });

    // Include store-nights with zero orders.
    const dates = [...new Set(launch.map(o => o.date))];

    const enabledStores = stores.filter(
        s => parseBoolean(s.night_enabled)
    );

    let totalNightStoreCost = 0;

    enabledStores.forEach(store => {
        dates.forEach(date => {
            totalNightStoreCost += number(
                costSheet.night_store_cost_per_store_per_night_inr
            );
        });
    });

    let allocatedNightStoreCost = 0;

    const result = launch.map(order => {
        const hour = order.hour;

        const riderCost = number(riderCosts[hour]);

        const packaging = number(
            costSheet.packaging_cost_per_order
        );

        const grossMargin = number(
            costSheet.gross_margin_on_goods
        );

        const netGoods = Math.max(
            0,
            order.gmv - order.discount
        );

        // Refunds reduce goods revenue.
        const netRevenue =
            grossMargin * (netGoods - order.refund) +
            order.delivery_fee;

        let storeCost = 0;

        if (order.isNight) {
            const store = storeMap.get(order.store_id);

            if (store && store.nightEnabled) {
                const key = order.store_id + "|" + order.date;

                const count = storeNightCounts[key] || 0;

                if (count > 0) {
                    storeCost =
                        number(costSheet.night_store_cost_per_store_per_night_inr) /
                        count;

                    allocatedNightStoreCost += storeCost;
                }
            }
        }

        return {
            ...order,
            riderCost,
            packaging,
            netRevenue,
            storeCost,
            margin: netRevenue - riderCost -
                packaging - storeCost
        };
    });

    return {
        rows: result,
        totalNightStoreCost,
        allocatedNightStoreCost
    };
}

/* ==========================================
   CALCULATE ALL 12 QUESTIONS
========================================== */

let analysisData = [];

function calculateMetrics() {
    const launch = sinceLaunchOrders();

    const marginResult = calculateMargins(launch);

    analysisData = marginResult.rows;

    const night = launch.filter(o => o.isNight);
    const day = launch.filter(o => !o.isNight);

    const total = launch.length;

    const totalNight = night.length;

    const nightShare = total
        ? totalNight / total * 100 : 0;

    const nightAOV = average(night, o => o.gmv);
    const dayAOV = average(day, o => o.gmv);

    const onTime = data =>
        data.length
            ? data.filter(o =>
                o.delivered <= o.promised
            ).length / data.length * 100
            : 0;

    const nightMargin = average(
        analysisData.filter(o => o.isNight),
        o => o.margin
    );

    const dayMargin = average(
        analysisData.filter(o => !o.isNight),
        o => o.margin
    );

    // City-wise net GMV.
    const cityGMV = {};

    launch.forEach(o => {
        cityGMV[o.city] =
            (cityGMV[o.city] || 0) +
            o.gmv - o.refund;
    });

    const rankedCities = Object.entries(cityGMV)
        .sort((a, b) => b[1] - a[1]);

    // City with lowest night contribution margin.
    const cityMargins = {};

    analysisData.filter(o => o.isNight).forEach(o => {
        if (!cityMargins[o.city]) {
            cityMargins[o.city] = {
                margin: 0,
                count: 0
            };
        }

        cityMargins[o.city].margin += o.margin;
        cityMargins[o.city].count++;
    });

    const worstCity = Object.entries(cityMargins)
        .map(([city, v]) => ({
            city,
            margin: v.margin / v.count
        }))
        .sort((a, b) => a.margin - b.margin)[0];

    // Night repeat rate.
    const nightCustomerOrders = {};

    night.forEach(o => {
        nightCustomerOrders[o.customer_id] =
            (nightCustomerOrders[o.customer_id] || 0) + 1;
    });

    const nightCustomers = Object.values(
        nightCustomerOrders
    );

    const repeatRate = nightCustomers.length
        ? nightCustomers.filter(n => n >= 2).length /
          nightCustomers.length * 100
        : 0;

    // Refund rate.
    const refundRate = data => {
        const gmv = data.reduce((s, o) => s + o.gmv, 0);
        const refunds = data.reduce((s, o) => s + o.refund, 0);

        return gmv ? refunds / gmv * 100 : 0;
    };

    // Experiment analysis.
    const experiment = calculateExperiment(launch);

    const answers = [
        {
            question: "1. Delivered orders after cleaning",
            result: orders.length.toLocaleString("en-IN"),
            query: "COUNT of unique delivered, non-test order IDs after cleaning."
        },
        {
            question: "2. Net GMV by city since launch",
            result: rankedCities.map(
                ([city, value], i) =>
                    `${i + 1}. ${city}: ${money(value)}`
            ).join(" | ") || "No data",
            query: "SUM(GMV - linked refunds) GROUP BY city ORDER BY net GMV DESC."
        },
        {
            question: "3. Night order share since launch",
            result: percent(nightShare),
            query: "Night delivered orders / all delivered orders since launch * 100."
        },
        {
            question: "4. Night and day average order value",
            result: `Night: ${money(nightAOV)} | Day: ${money(dayAOV)}`,
            query: "AVG(GMV) GROUP BY night/day for delivered orders since launch."
        },
        {
            question: "5. On-time delivery percentage",
            result: `Night: ${percent(onTime(night))} | Day: ${percent(onTime(day))}`,
            query: "COUNT(delivered_minutes <= promised_minutes) / delivered orders * 100."
        },
        {
            question: "6. Contribution margin per order",
            result: `Night: ${money(nightMargin)} | Day: ${money(dayMargin)}`,
            query: "AVG(net revenue - rider cost - packaging - allocated night store cost)."
        },
        {
            question: "7. Most negative night margin city",
            result: worstCity
                ? `${worstCity.city}: ${money(worstCity.margin)}`
                : "No night data",
            query: "GROUP BY city; ORDER BY AVG(night contribution margin) ASC."
        },
        {
            question: "8. Night repeat rate",
            result: percent(repeatRate),
            query: "Customers with 2+ night orders / customers with at least 1 night order * 100."
        },
        {
            question: "9. Refund rate",
            result: `Night: ${percent(refundRate(night))} | Day: ${percent(refundRate(day))}`,
            query: "SUM(refunded GMV) / SUM(GMV) * 100, grouped by order time band."
        },
        {
            question: "10. Duplicate rows removed",
            result: cleaningStats.duplicates.toLocaleString("en-IN"),
            query: "Raw rows minus first occurrence of each non-empty order_id."
        },
        {
            question: "11. Raw UTC timestamp rows",
            result: cleaningStats.utcRows.toLocaleString("en-IN"),
            query: "COUNT raw rows whose created_at timestamp ends in Z."
        },
        {
            question: "12. Experiment night orders per assigned user",
            result: `Free: ${experiment.freeRate.toFixed(4)} | Control: ${experiment.controlRate.toFixed(4)} | Lift: ${percent(experiment.lift)}`,
            query: "Night orders per assigned user by experiment group; lift = (free/control - 1) * 100."
        }
    ];

    renderAnswers(answers);

    window.zipptoMetrics = {
        total,
        nightShare,
        nightAOV,
        dayAOV,
        nightMargin,
        dayMargin,
        repeatRate,
        cityGMV,
        experiment,
        onTimeNight: onTime(night),
        onTimeDay: onTime(day),
        refundNight: refundRate(night),
        refundDay: refundRate(day),
        totalNightStoreCost: marginResult.totalNightStoreCost
    };

    console.log("Business analysis completed:", window.zipptoMetrics);
}

/* ==========================================
   RENDER ANSWERS TABLE
========================================== */

function renderAnswers(answers) {
    const tbody = document.getElementById("answers");

    if (!tbody) return;

    tbody.innerHTML = "";

    answers.forEach(item => {
        const tr = document.createElement("tr");

        [item.question, item.result, item.query].forEach(value => {
            const td = document.createElement("td");
            td.textContent = value;
            tr.appendChild(td);
        });

        tbody.appendChild(tr);
    });

    // Add query column header.
    const header = document.querySelector(
        "#phase4 thead tr"
    );

    if (header && header.children.length === 3) {
        header.children[2].textContent = "Result / Query";
    }
}

/* ==========================================
   EXPERIMENT ANALYSIS
========================================== */

function calculateExperiment(launch) {
    const assignmentMap = new Map();

    assignments.forEach(a => {
        assignmentMap.set(
            String(a.customer_id).trim(),
            String(a.experiment_group).trim().toLowerCase()
        );
    });

    const counts = {
        free: 0,
        control: 0
    };

    const users = {
        free: new Set(),
        control: new Set()
    };

    assignments.forEach(a => {
        const group = String(a.experiment_group)
            .trim().toLowerCase();

        if (group === "free_delivery") {
            users.free.add(a.customer_id);
        }

        if (group === "control") {
            users.control.add(a.customer_id);
        }
    });

    launch.filter(o => o.isNight).forEach(o => {
        const group = assignmentMap.get(o.customer_id);

        if (group === "free_delivery") counts.free++;
        if (group === "control") counts.control++;
    });

    const freeRate = users.free.size
        ? counts.free / users.free.size : 0;

    const controlRate = users.control.size
        ? counts.control / users.control.size : 0;

    const lift = controlRate
        ? (freeRate / controlRate - 1) * 100
        : 0;

    setText("freeOrders", freeRate.toFixed(4));
    setText("controlOrders", controlRate.toFixed(4));
    setText("lift", percent(lift));

    return {
        freeRate,
        controlRate,
        lift,
        freeUsers: users.free.size,
        controlUsers: users.control.size
    };
}

/* ==========================================
   INTERACTIVE DASHBOARD
========================================== */

function updateDashboard() {
    if (!orders.length) return;

    const city = document.getElementById("cityFilter")?.value || "All";
    const time = document.getElementById("timeFilter")?.value || "All";

    let data = orders.filter(isSinceLaunch);

    if (city !== "All") {
        data = data.filter(o => o.city === city);
    }

    if (time === "Night") {
        data = data.filter(o => o.isNight);
    }

    if (time === "Day") {
        data = data.filter(o => !o.isNight);
    }

    const total = data.length;

    const gmv = data.reduce((s, o) => s + o.gmv, 0);

    const aov = total ? gmv / total : 0;

    const nightCount = data.filter(o => o.isNight).length;

    const nightShare = total
        ? nightCount / total * 100 : 0;

    setText("totalOrders", total.toLocaleString("en-IN"));
    setText("totalGMV", money(gmv));
    setText("averageValue", money(aov));
    setText("nightShare", percent(nightShare));

    updateCharts(data);
}

/* ==========================================
   CHARTS
========================================== */

function updateCharts(data) {
    if (typeof Chart === "undefined") return;

    const nightCount = data.filter(o => o.isNight).length;
    const dayCount = data.length - nightCount;

    const nightCanvas = document.getElementById("nightChart");
    const cityCanvas = document.getElementById("cityChart");

    if (!nightCanvas || !cityCanvas) return;

    if (nightChart) nightChart.destroy();
    if (cityChart) cityChart.destroy();

    nightChart = new Chart(nightCanvas, {
        type: "doughnut",
        data: {
            labels: ["Night Orders", "Day Orders"],
            datasets: [{
                data: [nightCount, dayCount],
                backgroundColor: ["#704bd4", "#a991e8"],
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom"
                }
            }
        }
    });

    const cityCounts = {};

    data.forEach(o => {
        cityCounts[o.city] =
            (cityCounts[o.city] || 0) + 1;
    });

    const cityNames = Object.keys(cityCounts);

    cityChart = new Chart(cityCanvas, {
        type: "bar",
        data: {
            labels: cityNames,
            datasets: [{
                label: "Delivered Orders",
                data: cityNames.map(c => cityCounts[c]),
                backgroundColor: "#7650dc",
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                y: {
                    beginAtZero: true
                }
            }
        }
    });
}

/* ==========================================
   ASK THE DATA
   Local rule-based assistant.
   Not an external GenAI connection.
========================================== */

function askData() {
    const input = document.getElementById("question");
    const output = document.getElementById("aiAnswer");

    if (!orders.length) {
        output.textContent = "Please upload the dataset first.";
        return;
    }

    const q = input.value.toLowerCase().trim();

    if (!q) {
        output.textContent = "Please enter a question.";
        return;
    }

    const m = window.zipptoMetrics;

    if (q.includes("night") && q.includes("margin")) {
        output.textContent =
            "Night contribution margin per order: " +
            money(m.nightMargin);
    } else if (q.includes("day") && q.includes("margin")) {
        output.textContent =
            "Day contribution margin per order: " +
            money(m.dayMargin);
    } else if (q.includes("repeat")) {
        output.textContent =
            "Night repeat rate: " + percent(m.repeatRate);
    } else if (q.includes("share")) {
        output.textContent =
            "Night order share: " + percent(m.nightShare);
    } else if (q.includes("aov") || q.includes("average order")) {
        output.textContent =
            "Night AOV: " + money(m.nightAOV) +
            " | Day AOV: " + money(m.dayAOV);
    } else if (q.includes("refund")) {
        output.textContent =
            "Night refund rate: " + percent(m.refundNight) +
            " | Day refund rate: " + percent(m.refundDay);
    } else if (q.includes("on time") || q.includes("ontime")) {
        output.textContent =
            "Night on-time: " + percent(m.onTimeNight) +
            " | Day on-time: " + percent(m.onTimeDay);
    } else if (q.includes("experiment") || q.includes("lift")) {
        output.textContent =
            "Free delivery lift: " + percent(m.experiment.lift);
    } else if (q.includes("city")) {
        output.textContent =
            Object.entries(m.cityGMV)
                .sort((a, b) => b[1] - a[1])
                .map(([name, value]) => name + ": " + money(value))
                .join("\n");
    } else {
        output.textContent =
            "Try asking: night margin, day margin, night share, " +
            "average order value, refund rate, on-time rate, " +
            "repeat rate, experiment lift or city GMV.";
    }
}

/* ==========================================
   CFO REPORT
========================================== */

function generateReport() {
    const output = document.getElementById("cfoReport");

    if (!output) return;

    if (!orders.length || !window.zipptoMetrics) {
        output.textContent =
            "Upload the dataset first to generate the CFO report.";
        return;
    }

    const m = window.zipptoMetrics;

    let decision;

    if (m.nightMargin > 0) {
        decision = "Night orders show a positive average contribution margin.";
    } else {
        decision = "Night orders show a negative average contribution margin.";
    }

    output.textContent =
        "ZIPPPTO NIGHT OWL - CFO SUMMARY\n\n" +
        "Decision: " + decision + "\n\n" +
        "Evidence 1: Night contribution margin per order: " +
        money(m.nightMargin) + ".\n\n" +
        "Evidence 2: Night order share: " +
        percent(m.nightShare) + ".\n\n" +
        "Evidence 3: Night repeat rate: " +
        percent(m.repeatRate) + ".\n\n" +
        "Day contribution margin per order: " +
        money(m.dayMargin) + ".\n\n" +
        "Free-delivery experiment lift: " +
        percent(m.experiment.lift) + ".\n\n" +
        "Risks: Store-night fixed costs, refund assumptions, " +
        "customer selection and experiment uncertainty should " +
        "be reviewed before making a rollout decision.\n\n" +
        "Note: This is a descriptive summary, not a complete " +
        "statistical experiment evaluation.";
}

/* ==========================================
   DOWNLOAD CFO REPORT
========================================== */

function downloadReport() {
    if (!orders.length) {
        alert("Please upload the dataset first.");
        return;
    }

    generateReport();

    const report =
        document.getElementById("cfoReport").textContent;

    const blob = new Blob([report], {
        type: "text/plain;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");

    a.href = url;
    a.download = "Zippto_Night_Owl_CFO_Report.txt";

    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(url);
}

/* ==========================================
   INITIAL PAGE SETUP
========================================== */

document.addEventListener("DOMContentLoaded", () => {
    console.log("Zippto Night Owl dashboard ready.");

    const fileInput = document.getElementById("zipFile");

    if (fileInput) {
        fileInput.addEventListener("change", () => {
            const file = fileInput.files[0];

            if (file) {
                setStatus("Selected: " + file.name);
            }
        });
    }
});
