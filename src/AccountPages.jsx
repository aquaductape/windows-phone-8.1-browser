import {onSettled} from 'solid-js';
import {attachControlContact} from './control-contact.js';
import './account-pages.css';

// Native "ADD AN ACCOUNT" rows: [icon file, title, subtitle]. The icons are the
// original SET.* resources (reference-assets/icon-mapping.json, account-*).
const accountRows=[
 ['microsoft','Microsoft account','Outlook.com, Xbox, Skype, and OneDrive'],
 ['exchange','Exchange','Exchange, Office 365'],
 ['yahoo','Yahoo! Mail'],
 ['mail','Google'],
 ['mail','iCloud'],
 ['mail','other account','POP and IMAP'],
 ['advanced','advanced setup']
];
const offline={title:"Can't connect",body:"We're having trouble connecting right now. Try again in a little while."};
const incomplete={title:"Can't get all accounts",body:"We can't get a full list of accounts right now. Make sure you have good reception. If you do, you may want to wait a little while before trying again."};

// Reusable page: Start's Outlook tile, and Settings > email+accounts > add an account.
// Only the Settings entry ends with "more" (native settings-add-account.png, ink x24-92 y743-759).
export function AddAccount(props){
 let root;
 onSettled(()=>attachControlContact(root,'.add-account-list>button',1.2));
 return <section class="add-account" aria-label="Add an account" ref={el=>{root=el}}>
  <header><h1>ADD AN ACCOUNT</h1></header>
  <div class="add-account-list">{accountRows.map(([icon,title,subtitle])=><button onClick={()=>props.onNotice(offline)}>
   <img src={`/native/accounts/${icon}.svg`} alt="" draggable="false"/><b>{title}</b>{subtitle&&<small>{subtitle}</small>}
  </button>)}{props.more&&<button class="add-account-more" onClick={()=>props.onNotice(incomplete)}>more</button>}</div>
 </section>;
}

export function KidsCorner(props){
 return <section class="kids-intro" aria-label="Kid's Corner">
  <h1>Kid's Corner</h1>
  <p>{"Kid's Corner is a place on your phone\nwhere you can share apps, videos, games,\nand music with your child. They'll have a\nStart screen of their own and easy access\nto the items you add there."}</p>
  <p>{"Your child can open Kid's Corner by\nswiping left from the lock screen."}</p>
  <button class="kids-learn" onClick={()=>props.onNotice(offline)}>Learn more</button>
  <footer class="app-bar"><button class="outline-button" onClick={()=>props.onNotice({title:'Kid’s Corner',body:'Choose games, music, videos, and apps in Settings to set up Kid’s Corner.'})}>next</button></footer>
 </section>;
}
