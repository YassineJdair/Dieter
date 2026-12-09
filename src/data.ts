export type Meal = "breakfast" | "lunch" | "dinner" | "snacks";
export const MEALS: [Meal, string][] = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
  ["snacks", "Snacks"],
];

// Approximate values for the portion sizes in the 7-day halal meal plan.
export const PLAN: { meal: Meal; name: string; kcal: number; protein: number }[] = [
  { meal: "breakfast", name: "3 eggs, 1 slice toast, spinach", kcal: 330, protein: 24 },
  { meal: "breakfast", name: "Greek yoghurt bowl (250 g, berries, oats, honey)", kcal: 370, protein: 28 },
  { meal: "breakfast", name: "Overnight protein oats with banana", kcal: 480, protein: 38 },
  { meal: "breakfast", name: "Shakshuka (3 eggs) with 1 slice toast", kcal: 380, protein: 24 },
  { meal: "breakfast", name: "Veg omelette (3 eggs) with 1 slice toast", kcal: 360, protein: 24 },
  { meal: "breakfast", name: "Brunch: eggs, halal chicken sausages, beans", kcal: 520, protein: 32 },
  { meal: "lunch", name: "Chicken and rice bowl", kcal: 550, protein: 48 },
  { meal: "lunch", name: "Chilli with baked potato", kcal: 520, protein: 40 },
  { meal: "lunch", name: "Chicken shawarma wrap", kcal: 480, protein: 40 },
  { meal: "lunch", name: "Tuna salad with egg and potatoes", kcal: 420, protein: 40 },
  { meal: "lunch", name: "Chicken tikka with rice (leftovers)", kcal: 580, protein: 48 },
  { meal: "lunch", name: "Lentil soup with chicken", kcal: 420, protein: 35 },
  { meal: "dinner", name: "Salmon, baby potatoes, broccoli", kcal: 600, protein: 40 },
  { meal: "dinner", name: "Chicken or turkey chilli with rice", kcal: 580, protein: 42 },
  { meal: "dinner", name: "Chicken shawarma plate", kcal: 560, protein: 45 },
  { meal: "dinner", name: "Beef kofta with bulgur and yoghurt", kcal: 620, protein: 45 },
  { meal: "dinner", name: "Chicken tikka with rice and salad", kcal: 580, protein: 48 },
  { meal: "dinner", name: "Grilled cod or sea bass with roast veg", kcal: 450, protein: 40 },
  { meal: "dinner", name: "Chicken tagine with couscous", kcal: 560, protein: 45 },
];

export const SNACKS: { name: string; kcal: number; protein: number; note: string }[] = [
  { name: "Protein shake (water)", kcal: 120, protein: 24, note: "Check the powder is halal-certified" },
  { name: "Skyr or 0% Greek yoghurt (150 g)", kcal: 90, protein: 15, note: "Check the label for gelatine" },
  { name: "2 boiled eggs", kcal: 150, protein: 12, note: "Batch-boil on Sunday" },
  { name: "Halal chicken or turkey slices (60 g)", kcal: 70, protein: 13, note: "Instead of ham" },
  { name: "Apple or orange", kcal: 80, protein: 0, note: "Fibre keeps you full" },
  { name: "Berries (150 g)", kcal: 60, protein: 1, note: "Frozen are fine" },
  { name: "2 rice cakes with 1 tbsp peanut butter", kcal: 170, protein: 5, note: "Good before the gym" },
  { name: "Almonds or pistachios (25 g)", kcal: 150, protein: 5, note: "A small handful only" },
  { name: "Veg sticks with 2 tbsp hummus", kcal: 130, protein: 4, note: "Carrot, cucumber, peppers" },
  { name: "3 dates with a glass of milk", kcal: 250, protein: 9, note: "Pre-workout" },
  { name: "Cottage cheese (150 g) with cucumber", kcal: 130, protein: 17, note: "High protein, low kcal" },
  { name: "Edamame beans (100 g)", kcal: 120, protein: 11, note: "Frozen aisle" },
];

export const SHOPPING_SEED: { category: string; name: string }[] = [
  ...["Chicken breast, about 1.2 kg", "Chicken thighs (boneless, skinless), about 1 kg", "Turkey or chicken mince, 500 g", "Lean beef mince (5%), 500 g", "Halal chicken sausages, 1 pack"].map((name) => ({ category: "Halal butcher", name })),
  ...["Salmon fillets x2", "Cod or sea bass fillets x2", "Tinned tuna in water x2", "Eggs x18"].map((name) => ({ category: "Fish and eggs", name })),
  ...["0% Greek yoghurt or Skyr, 1 kg", "Milk, 2 L", "Hummus, 1 tub", "Cottage cheese"].map((name) => ({ category: "Fridge", name })),
  ...["Spinach, mixed leaves, cucumber, cherry tomatoes", "Peppers x6, onions x4, mushrooms", "Broccoli, carrots, courgette", "Baby potatoes 1 kg + 2 baking potatoes", "Bananas, berries, apples, lemons", "Garlic, ginger, mint, coriander"].map((name) => ({ category: "Fruit and veg", name })),
  ...["Rice, oats, couscous or bulgur", "Red lentils", "Wholegrain bread, pittas and wraps", "Tinned tomatoes x3, kidney beans, chickpeas, baked beans", "Spices: cumin, paprika, ras el hanout, tikka mix", "Olive oil spray, honey, peanut butter", "Dates, almonds, rice cakes", "Halal-certified protein powder"].map((name) => ({ category: "Cupboard", name })),
];
export const SHOP_CATS = ["Halal butcher", "Fish and eggs", "Fridge", "Fruit and veg", "Cupboard", "Frozen", "Other"];

// Dinner ideas: halal, high-protein, with a quick method and a shopping list.
export const DINNERS: { name: string; kcal: number; protein: number; mins: number; steps: string; shop: { category: string; name: string }[] }[] = [
  { name: "Lemon garlic salmon, baby potatoes, broccoli", kcal: 600, protein: 40, mins: 30,
    steps: "Roast halved baby potatoes at 200°C for 15 min. Add salmon with lemon, garlic and paprika and the broccoli; roast 12–15 min more.",
    shop: [{ category: "Fish and eggs", name: "Salmon fillets x2" }, { category: "Fruit and veg", name: "Baby potatoes, broccoli, lemon, garlic" }] },
  { name: "Chicken shawarma plate", kcal: 560, protein: 45, mins: 30,
    steps: "Toss sliced skinless chicken thighs in yoghurt, garlic, cumin, paprika and lemon. Pan-fry or grill 10–12 min. Serve with big salad, 1 tbsp hummus and half a wholemeal pitta.",
    shop: [{ category: "Halal butcher", name: "Chicken thighs (boneless, skinless)" }, { category: "Fridge", name: "Greek yoghurt, hummus" }, { category: "Cupboard", name: "Wholemeal pittas, shawarma spice" }, { category: "Fruit and veg", name: "Salad leaves, cucumber, tomatoes" }] },
  { name: "Beef kofta with bulgur and minty yoghurt", kcal: 620, protein: 45, mins: 35,
    steps: "Mix 5% beef mince with grated onion, parsley, cumin and cinnamon; shape and grill 10 min. Cook bulgur. Serve with yoghurt, cucumber and mint.",
    shop: [{ category: "Halal butcher", name: "Lean beef mince (5%)" }, { category: "Cupboard", name: "Bulgur wheat, cumin, cinnamon" }, { category: "Fruit and veg", name: "Onion, parsley, mint, cucumber" }, { category: "Fridge", name: "Greek yoghurt" }] },
  { name: "Chicken tikka with rice and salad", kcal: 580, protein: 48, mins: 35,
    steps: "Marinate chicken breast chunks in yoghurt and tikka spice for 10+ min. Roast at 220°C for 18–20 min. Serve with a fist of rice and salad.",
    shop: [{ category: "Halal butcher", name: "Chicken breast" }, { category: "Fridge", name: "Greek yoghurt" }, { category: "Cupboard", name: "Tikka spice, rice" }, { category: "Fruit and veg", name: "Salad, red onion, lemon" }] },
  { name: "Turkey chilli with rice", kcal: 580, protein: 42, mins: 40,
    steps: "Brown turkey mince with onion and peppers. Add chopped tomatoes, kidney beans, cumin, chilli and paprika; simmer 20 min. Serve with rice. Makes leftovers.",
    shop: [{ category: "Halal butcher", name: "Turkey or chicken mince" }, { category: "Cupboard", name: "Chopped tomatoes, kidney beans, chilli powder, rice" }, { category: "Fruit and veg", name: "Onion, peppers" }] },
  { name: "Grilled sea bass with roast veg", kcal: 450, protein: 40, mins: 30,
    steps: "Roast courgette, peppers and red onion at 200°C for 20 min. Pan-fry sea bass skin-side down 4 min, flip 1 min. Finish with lemon.",
    shop: [{ category: "Fish and eggs", name: "Sea bass or cod fillets x2" }, { category: "Fruit and veg", name: "Courgette, peppers, red onion, lemon" }] },
  { name: "Chicken and vegetable tagine with couscous", kcal: 560, protein: 45, mins: 45,
    steps: "Brown chicken with onion, ginger, garlic and ras el hanout. Add carrots, courgette, chickpeas and tinned tomatoes; simmer 25 min. Serve with a fist of couscous.",
    shop: [{ category: "Halal butcher", name: "Chicken thighs" }, { category: "Cupboard", name: "Ras el hanout, chickpeas, chopped tomatoes, couscous" }, { category: "Fruit and veg", name: "Carrots, courgette, onion, ginger, garlic" }] },
  { name: "Prawn and veg stir-fry with noodles", kcal: 480, protein: 38, mins: 20,
    steps: "Stir-fry prawns with garlic, ginger, peppers, broccoli and spring onion. Add soy and a little honey. Toss with one nest of noodles.",
    shop: [{ category: "Fish and eggs", name: "Prawns, 300 g" }, { category: "Fruit and veg", name: "Peppers, broccoli, spring onion, ginger" }, { category: "Cupboard", name: "Soy sauce, egg noodles" }] },
  { name: "Lentil and chicken soup (harira-style)", kcal: 420, protein: 35, mins: 40,
    steps: "Soften onion, celery and garlic. Add red lentils, chopped tomatoes, cumin, turmeric, stock and shredded chicken; simmer 25 min. Finish with lemon and coriander.",
    shop: [{ category: "Cupboard", name: "Red lentils, chopped tomatoes, stock cubes (check halal)" }, { category: "Halal butcher", name: "Chicken breast" }, { category: "Fruit and veg", name: "Onion, celery, coriander, lemon" }] },
  { name: "Egg and veg shakshuka (light dinner)", kcal: 380, protein: 24, mins: 25,
    steps: "Simmer peppers, onion, garlic and chopped tomatoes with cumin and paprika 10 min. Make wells, crack in 3 eggs, cover 6–8 min. One slice of toast.",
    shop: [{ category: "Fish and eggs", name: "Eggs" }, { category: "Cupboard", name: "Chopped tomatoes, cumin, paprika" }, { category: "Fruit and veg", name: "Peppers, onion, garlic" }] },
];
