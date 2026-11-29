/* Get references to DOM elements */
const categoryFilter = document.getElementById("categoryFilter");
const productSearch = document.getElementById("productSearch");
const productsContainer = document.getElementById("productsContainer");
const selectedProductsList = document.getElementById("selectedProductsList");
const generateBtn = document.getElementById("generateRoutine");
const clearAllBtn = document.getElementById("clearAll");
const dirToggle = document.getElementById("dirToggle");
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const chatWindow = document.getElementById("chatWindow");

// My Cloudflare Worker URL (it keeps the OpenAI API key secret)
const WORKER_URL = "https://loreal-chatbot.jake-239.workers.dev/";

// All products from products.json get stored here
let allProducts = [];

// The ids of the products the user picked (loaded from localStorage if saved)
let selectedIds = JSON.parse(localStorage.getItem("selectedProducts")) || [];

// The system prompt tells the AI how to act
const systemPrompt = `You are a L'Oréal beauty advisor.
Build personalized routines using the products the user selected, and explain
what order to use them in and when (morning or night).
After the routine, answer follow-up questions about the routine or about skincare,
haircare, makeup, fragrance and other beauty topics.
If the user asks about something unrelated, politely say you can only help with
beauty routines and L'Oréal products.
When you have web search results, include the links.
Keep answers short and easy to read.`;

// Conversation history so the chatbot remembers the whole chat
const messages = [{ role: "system", content: systemPrompt }];

/* Show initial placeholder until user selects a category */
productsContainer.innerHTML = `
  <div class="placeholder-message">
    Select a category to view products
  </div>
`;

/* Load product data from JSON file */
async function loadProducts() {
  const response = await fetch("products.json");
  const data = await response.json();
  return data.products;
}

/* Create HTML for displaying product cards */
function displayProducts(products) {
  if (products.length === 0) {
    productsContainer.innerHTML = `<div class="placeholder-message">No products found</div>`;
    return;
  }

  productsContainer.innerHTML = products
    .map(
      (product) => `
    <div class="product-card ${selectedIds.includes(product.id) ? "selected" : ""}" data-id="${product.id}">
      <img src="${product.image}" alt="${product.name}">
      <div class="product-info">
        <h3>${product.name}</h3>
        <p>${product.brand}</p>
        <button class="desc-btn" type="button">Details</button>
        <p class="product-desc">${product.description}</p>
      </div>
    </div>
  `
    )
    .join("");
}

/* Show products that match the category AND the search text */
function filterProducts() {
  const category = categoryFilter.value;
  const searchText = productSearch.value.trim().toLowerCase();

  // Nothing picked yet, so show the placeholder
  if (category === "" && searchText === "") {
    productsContainer.innerHTML = `<div class="placeholder-message">Select a category to view products</div>`;
    return;
  }

  const filteredProducts = allProducts.filter((product) => {
    const matchesCategory = category === "" || product.category === category;
    const text = `${product.name} ${product.brand} ${product.description}`.toLowerCase();
    const matchesSearch = text.includes(searchText);
    return matchesCategory && matchesSearch;
  });

  displayProducts(filteredProducts);
}

/* Filter products when the category changes or the user types */
categoryFilter.addEventListener("change", filterProducts);
productSearch.addEventListener("input", filterProducts);

/* Clicking a card selects or unselects it. The Details button shows the description */
productsContainer.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (!card) return;

  // Details button: show or hide the description instead of selecting
  if (e.target.classList.contains("desc-btn")) {
    card.classList.toggle("show-desc");
    e.target.textContent = card.classList.contains("show-desc") ? "Hide details" : "Details";
    return;
  }

  const id = Number(card.dataset.id);
  if (selectedIds.includes(id)) {
    selectedIds = selectedIds.filter((selectedId) => selectedId !== id);
  } else {
    selectedIds.push(id);
  }

  card.classList.toggle("selected");
  saveAndShowSelected();
});

/* Save the selected products to localStorage and update the list */
function saveAndShowSelected() {
  localStorage.setItem("selectedProducts", JSON.stringify(selectedIds));

  if (selectedIds.length === 0) {
    selectedProductsList.innerHTML = `<p class="empty-text">No products selected yet</p>`;
    return;
  }

  selectedProductsList.innerHTML = selectedIds
    .map((id) => {
      const product = allProducts.find((p) => p.id === id);
      return `
      <div class="selected-item">
        ${product.name}
        <button class="remove-btn" data-id="${id}" aria-label="Remove ${product.name}">&times;</button>
      </div>
    `;
    })
    .join("");
}

/* Remove one product from the selected list */
selectedProductsList.addEventListener("click", (e) => {
  if (!e.target.classList.contains("remove-btn")) return;

  const id = Number(e.target.dataset.id);
  selectedIds = selectedIds.filter((selectedId) => selectedId !== id);
  saveAndShowSelected();
  filterProducts(); // redraw the grid so the card is unmarked
});

/* Clear all selected products */
clearAllBtn.addEventListener("click", () => {
  selectedIds = [];
  saveAndShowSelected();
  filterProducts();
});

/* Switch between LTR and RTL layout */
dirToggle.addEventListener("click", () => {
  const html = document.documentElement;
  const isRtl = html.dir === "rtl";
  html.dir = isRtl ? "ltr" : "rtl";
  dirToggle.textContent = isRtl ? "RTL" : "LTR";
});

/* Turn **bold** and [links](url) from the AI into HTML */
function formatReply(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/^-{3,}\s*$/gm, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, `<a href="$2" target="_blank" rel="noopener">$1</a>`)
    .replace(/^#+\s*/gm, "");
}

/* Add a chat bubble to the chat window */
function addMessage(text, sender) {
  const bubble = document.createElement("div");
  bubble.className = `msg ${sender}`;
  bubble.textContent = text;
  chatWindow.appendChild(bubble);
  chatWindow.scrollTop = chatWindow.scrollHeight;
  return bubble;
}

/* Send the conversation to the Worker and show the reply.
   useWebSearch = true uses the search model (for the routine).
   Follow-ups use the normal model because it sticks to beauty topics better. */
async function getAIReply(useWebSearch) {
  const loadingBubble = addMessage("Thinking…", "ai loading");
  generateBtn.disabled = true;

  try {
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages, webSearch: useWebSearch }),
    });
    const data = await response.json();

    if (!data.choices) {
      console.error("API error:", data);
      throw new Error("No reply from the API");
    }

    const reply = data.choices[0].message.content;
    messages.push({ role: "assistant", content: reply });

    // Show the reply, plus any web sources the AI used
    loadingBubble.classList.remove("loading");
    loadingBubble.innerHTML = formatReply(reply);

    const sources = data.choices[0].message.annotations || [];
    if (sources.length > 0) {
      const links = sources
        .filter((s) => s.type === "url_citation")
        .map((s) => `<li><a href="${s.url_citation.url}" target="_blank" rel="noopener">${s.url_citation.title}</a></li>`)
        .join("");
      loadingBubble.innerHTML += `<p class="sources-title">Sources:</p><ul class="sources">${links}</ul>`;
    }
  } catch (error) {
    console.error(error);
    loadingBubble.classList.remove("loading");
    loadingBubble.textContent = "Sorry, I couldn't connect right now. Please try again.";
    messages.pop(); // take the last question back out so the history stays right
  } finally {
    generateBtn.disabled = false;
    chatWindow.scrollTop = chatWindow.scrollHeight;
  }
}

/* Generate Routine button: send the selected products to the AI */
generateBtn.addEventListener("click", () => {
  if (selectedIds.length === 0) {
    addMessage("Select at least one product first, then click Generate Routine.", "ai");
    return;
  }

  // Only send the info the AI needs for each selected product
  const selectedProducts = selectedIds.map((id) => {
    const product = allProducts.find((p) => p.id === id);
    return {
      name: product.name,
      brand: product.brand,
      category: product.category,
      description: product.description,
    };
  });

  addMessage("Generate a routine with my selected products.", "user");
  messages.push({
    role: "user",
    content: `Build me a routine using these products: ${JSON.stringify(selectedProducts)}. Include current info about these products from the web, with links.`,
  });

  getAIReply(true);
});

/* Chat form: follow-up questions */
chatForm.addEventListener("submit", (e) => {
  e.preventDefault();

  const question = userInput.value.trim();
  if (question === "") return;

  addMessage(question, "user");
  messages.push({ role: "user", content: question });
  userInput.value = "";

  getAIReply(false);
});

/* When the page loads, get the products and show any saved selections */
async function init() {
  allProducts = await loadProducts();
  saveAndShowSelected();
  addMessage("👋 Hi! Pick some products above, then click Generate Routine to get your personalized routine.", "ai");
}

init();
