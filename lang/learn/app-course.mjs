// A starter builds on the previous exercise. The same samples and checks are shipped to the browser.
const todo1 = `let task = "Water plants"
print("My to-do list")`;
const todo2 = `let tasks = ["Water plants", "Call Sam"]
print("My to-do list")
print(f"{len(tasks)} tasks")`;
const showTasks = `fn show(tasks: [String]) {
  print(f"{len(tasks)} tasks")
  for i, task in tasks {
    print(f"{i + 1}. {task}")
  }
}`;
const todo3 = `${showTasks}

let tasks = ["Water plants", "Call Sam"]
print("My to-do list")
while true {
  let command = input("Type add, list or quit: ")
  if command == "quit" { stop }
  if command == "list" { show(tasks) }
  if command == "add" {
    let task = input("New task: ")
  }
}
print("Bye!")`;
const todo3Done = todo3.replace('let task = input("New task: ")', 'let task = input("New task: ")\n    tasks.push(task)');
const todo4 = todo3Done.replace("add, list or quit", "add, list, done or quit")
  .replace('  if command == "add"', `  if command == "done" {
    let answer = input("Which number? ")
    if let number = answer.toInt() {
      if number in 1..len(tasks) {
        print("Mark the task done here.")
      } else {
        print("Pick a number shown on the list.")
      }
    } else {
      print("Type a task number.")
    }
  }
  if command == "add"`);
const game1 = `let secret = "moon"
let guess = input("Guess the word: ")
if guess == secret {
  print("You got it!")
}`;
const game2 = `fn play(secret: String) {
  let guess = input("Guess the word: ")
  if guess == secret {
    print("You got it!")
    return
  }
  print("Keep guessing.")
  print(f"The word was {secret}.")
}

play("moon")`;
const game2Done = game2.replace(
  `  let guess = input("Guess the word: ")
  if guess == secret {
    print("You got it!")
    return
  }
  print("Keep guessing.")`,
  `  for attempt in 1..3 {
    let guess = input("Guess the word: ")
    if guess == secret {
      print("You got it!")
      return
    }
    if attempt < 3 { print("Keep guessing.") }
  }`);
const game3 = 'import math\n\n' + game2Done.replace('play("moon")',
  `let words = ["planet", "rain", "wind"]
let secret = words[math.randomInt(0, len(words))]
print(f"The word starts with {secret[0]}.")
play(secret)`);
const listAndQuit = ["list", "quit"];
const addAndList = ["add", "Buy milk", "list", "quit"];
const finishAndList = ["done", "2", "list", "quit"];

export const projects = {
  course: { track: "projects", projects: true, nextHref: "/mycel/learn/", nextLabel: "the Mycel tour", finishTitle: "You built a to-do list and a game" },
  levels: [
    { num: 0, title: "To-do list", desc: "Show the things you need to do, then add and finish tasks." },
    { num: 1, title: "Word guessing game", desc: "Let the player guess a mystery word in three tries." },
  ],
  lessons: [
    {
      id: "todo-first-task", level: 0, title: "Show your first task",
      text: '<p><code>print</code> puts words on the screen. The line with <code>let</code> gives the words “Water plants” a name called <code>task</code>. A <span data-glossary="variable">variable</span> is a name you can use later.</p>',
      code: todo1, out: "My to-do list",
      task: 'Add <code>print(task)</code> on the next line so the app shows what you need to do.',
      hints: ["Put the new print line below the title.", "Use the name task without quotes."],
      solution: todo1 + "\nprint(task)",
      tests: [{ out: "My to-do list\nWater plants" }, { append: '\nprint(task)', last: "Water plants" }],
      require: ["print(task)"],
    },
    {
      id: "todo-show-tasks", level: 0, title: "Show a list of tasks",
      text: '<p>Now the app has two tasks in a list. You can use a loop to show them one at a time. In <code>for i, task in tasks</code>, <code>i</code> is the position, starting at 0.</p>',
      code: todo2, out: "My to-do list\n2 tasks",
      task: 'Show each task on its own line, starting with <code>1. Water plants</code> and then <code>2. Call Sam</code>.',
      hints: ["Add for i, task in tasks { } below the count.", 'Put print(f"{i + 1}. {task}") inside the braces.'],
      solution: todo2 + '\nfor i, task in tasks {\n  print(f"{i + 1}. {task}")\n}',
      tests: [{ out: "My to-do list\n2 tasks\n1. Water plants\n2. Call Sam" }],
      require: ["for ", "in tasks"],
    },
    {
      id: "todo-add-tasks", level: 0, title: "Let someone add a task",
      text: '<p>The app puts the list-printing code in a function called <code>show</code>. A new loop reads a command with <code>input</code> and runs until the person types <code>quit</code>.</p>',
      code: todo3, inputs: listAndQuit,
      task: 'Under <code>let task = input(...)</code>, add the new task to the list. Try <code>add</code>, enter a task, then try <code>list</code> and <code>quit</code>.',
      hints: ["The list is named tasks, with an s.", "tasks.push(task) adds the new text to the end."],
      solution: todo3Done,
      tests: [
        { inputs: listAndQuit, has: ["2 tasks\n1. Water plants\n2. Call Sam"], last: "Bye!" },
        { inputs: addAndList, has: ["3 tasks\n1. Water plants\n2. Call Sam\n3. Buy milk"], last: "Bye!" },
        { inputs: ["add", "Read a book", "list", "quit"], has: ["3. Read a book"], last: "Bye!" },
      ],
    },
    {
      id: "todo-finish", level: 0, title: "Finish a task",
      text: '<p>The new <code>done</code> command asks for a number. <code>toInt()</code> reads a whole number from text, and <code>in</code> checks that it is on the list of valid numbers. For a prompt that keeps asking until the answer is valid, Mycel also has <code>askInt(prompt, min: ..., max: ...)</code>.</p>',
      code: todo4, inputs: finishAndList,
      task: 'Replace the placeholder line with code that removes the chosen task and prints it, for example <code>Done: Call Sam</code>. The remaining tasks should still show when you type <code>list</code>.',
      hints: ["The first spot in a list is 0, so use number - 1.", 'Save tasks.removeAt(number - 1) in a variable named finished, then print(f"Done: {finished}").'],
      solution: todo4.replace('print("Mark the task done here.")',
        'let finished = tasks.removeAt(number - 1)\n        print(f"Done: {finished}")'),
      tests: [
        { inputs: finishAndList, has: ["Done: Call Sam\n", "1 tasks\n1. Water plants\n"], last: "Bye!" },
        { inputs: ["done", "99", "done", "oops", "list", "quit"], has: ["Pick a number shown on the list.", "Type a task number.", "2 tasks\n1. Water plants\n2. Call Sam"], last: "Bye!" },
        { inputs: ["add", "Buy milk", "done", "1", "list", "quit"], has: ["Done: Water plants\n", "2 tasks\n1. Call Sam\n2. Buy milk\n"], last: "Bye!" },
      ],
      finished: true,
    },
    {
      id: "game-check-guess", level: 1, title: "Check a guess",
      text: '<p>Start a new app. <code>input</code> asks for a guess. The condition <code>guess == secret</code> checks whether both pieces of text are the same.</p>',
      code: game1, inputs: ["moon"], out: "Guess the word: moon\nYou got it!",
      task: 'Add an <code>else</code> branch that prints <code>Keep guessing.</code> when the guess is wrong.',
      hints: ["Write else right after the closing brace of the if block.", 'Put print("Keep guessing.") between the new braces.'],
      solution: game1 + ' else {\n  print("Keep guessing.")\n}',
      tests: [{ inputs: ["moon"], last: "You got it!" }, { inputs: ["rain"], last: "Keep guessing." }],
    },
    {
      id: "game-three-guesses", level: 1, title: "Give the player three tries",
      text: '<p>The guessing code is now in a function called <code>play</code>. Use a loop over the range <code>1..3</code> to give the player three tries. <code>return</code> ends the game as soon as they get it right.</p>',
      code: game2, inputs: ["rain"],
      task: 'Try three guesses. After a wrong guess, print <code>Keep guessing.</code> if there is another try. Reveal the word after the third miss.',
      hints: ["Put the guessing code inside for attempt in 1..3 { }.", "Keep the line that reveals the word outside the loop."],
      solution: game2Done,
      tests: [
        { inputs: ["moon"], out: "Guess the word: moon\nYou got it!" },
        { inputs: ["rain", "rock", "moon"], last: "You got it!" },
        { inputs: ["rain", "rock", "sand"], out: "Guess the word: rain\nKeep guessing.\nGuess the word: rock\nKeep guessing.\nGuess the word: sand\nThe word was moon." },
      ],
    },
    {
      id: "game-clues", level: 1, title: "Pick a word and give clues",
      text: '<p>Mycel picks a word from the list with <code>math.randomInt</code>. The game already shows the first letter. You can use <code>len(secret)</code> to count the letters.</p>',
      code: game3, inputs: ["sun", "rock", "sand"],
      task: 'Before the first guess, also show the length of the secret word in a line like <code>It has 4 letters.</code>',
      hints: ["The secret is chosen just above play(secret).", 'Add print(f"It has {len(secret)} letters.") before calling play.'],
      solution: game3.replace("play(secret)", 'print(f"It has {len(secret)} letters.")\nplay(secret)'),
      tests: [
        { inputs: ["sun", "rock", "sand"], has: ["The word starts with p.\nIt has 6 letters.\n"], last: "The word was planet." },
        { inputs: ["planet"], last: "You got it!", has: ["It has 6 letters.\n"] },
      ],
      require: ["len(secret)"],
      finished: true,
    },
  ],
};
