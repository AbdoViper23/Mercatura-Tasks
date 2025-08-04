use candid::{CandidType,Decode,Deserialize,Encode};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::{BoundedStorable ,DefaultMemoryImpl, StableBTreeMap,Storable};
use std::{cell::RefCell,borrow::Cow};
use std::collections::HashMap;

type Memory = VirtualMemory<DefaultMemoryImpl>;

const MAX_MEMORY_SIZE:u32=5000;


thread_local! {

    static MEMORY_MANAGER: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    
    static AUCTION_MAP: RefCell<StableBTreeMap<u64, AuctionData, Memory>> = RefCell::new(
        StableBTreeMap::init(
            MEMORY_MANAGER.with(|m| m.borrow().get(MemoryId::new(0)))
        )
    );

    static NEXT_ID: RefCell<u64> = RefCell::new(1);
}

#[derive(CandidType, Deserialize, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct StorablePrincipal(pub candid::Principal);
impl Storable for StorablePrincipal {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(Encode!(&self.0).unwrap())
    }

    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        Self(Decode!(bytes.as_ref(), candid::Principal).unwrap())
    }
}
impl BoundedStorable for StorablePrincipal {
    const MAX_SIZE: u32 = 29;
    const IS_FIXED_SIZE: bool = false;
}

impl Storable for AuctionData {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(Encode!(self).expect("Failed to Encode with candid"))
    }

    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        Decode!(bytes.as_ref(),Self).expect("Failed to Decode with candid")
    }
}
impl BoundedStorable for AuctionData {
    const MAX_SIZE: u32 = MAX_MEMORY_SIZE; 
    const IS_FIXED_SIZE: bool = false;
}

#[derive(CandidType, Deserialize, Clone, Debug)]
struct AuctionData {
    start_price:u64,
    end_at:u64,

    started:bool,

    finished:bool,
    max_price:u64,

    winner:candid::Principal,
    owner:candid::Principal,
    
    token_url:String,

    balances: HashMap<candid::Principal, u64>,
}

impl AuctionData {
    fn new (start_price:u64 ,end_at:u64,token_url:String)->Self{
        AuctionData {
            start_price,
            end_at,
            started:false,
            finished:false,
            max_price:start_price,
            winner:ic_cdk::caller(),
            owner:ic_cdk::caller(),
            token_url,
            balances: HashMap::new(),
        }
    }

    fn bid(&mut self,amount:u64)->Result<u64, String>{
        if self.max_price>=amount {
           return  Err(format!("U must bid with valuo bigger then: {}", self.max_price));
        }
        let caller=ic_cdk::caller();
        let old =self.balances.get(&caller).unwrap_or(&0);
        let max_price=amount+old;

        self.max_price=max_price;        
        self.balances.insert(caller, max_price);
        self.winner=caller;

        Ok(self.max_price)
    }

    fn start(&mut self) -> Result<(), String> {
        if self.owner != ic_cdk::caller() {
            return Err("You must be the owner to start this auction".to_string());
        }
        
        if self.started {
            return Err("Auction has already started".to_string());
        }
        
        // بدء المزاد
        self.started = true;
        Ok(())
    }
     
    fn update (&mut self,new_token_url:String)->Result<(),String>{
        if ic_cdk::caller()==self.owner {
            self.token_url=new_token_url;
            Ok(())
        }
        else{
            Err("u must be the owner to Edit this".to_string())
        }
    }

    fn stop(&mut self) -> Result<(), String> {
        if self.owner != ic_cdk::caller() {
            return Err("Only owner can stop the auction".to_string());
        }
        if !self.started {
            return Err("Auction must be started first".to_string());
        }
        if self.finished {
            return Err("Auction already finished".to_string());
        }

        self.balances.insert(self.winner, 0); // make winner balance with 0
        // give the item to the winner
        
        self.finished = true;
        Ok(())
    }
    
    fn withdraw(&mut self)->Result<u64,String>{
        if ic_cdk::caller()==self.winner{
            return Err("winner cannt withdraw money back".to_string());
        }

        let amount= *self.balances.get(&ic_cdk::caller()).unwrap_or(&0);
        if amount == 0 {
            return Err("No balance to withdraw".to_string());
        }
        self.balances.remove(&ic_cdk::caller());

        //send {amount} to the caller
        
        Ok(amount)

    }

}

#[ic_cdk::update]
fn withdraw(id:u64)-> Result<u64, String>{
    AUCTION_MAP.with(|mp|{
        let mut map=mp.borrow_mut();
        match map.get(&id) {
            Some(mut auction) => {
                let res=auction.withdraw();
                map.insert(id, auction);
                res
            },
            None => Err("Auction not found".to_string()),
        }
    })
}

#[ic_cdk::query]
fn list() -> Vec<AuctionData> {
    AUCTION_MAP.with(|map| {
        map.borrow()
            .iter()
            .map(|(_, auction)| auction.clone())
            .collect()
    })
}

#[ic_cdk::update]
fn new_auction(start_price:u64 ,end_at:u64,token_url:String)->Result<u64,String>{
    let auction = AuctionData::new(start_price, end_at, token_url);
    AUCTION_MAP.with(|mp|{
        NEXT_ID.with(|next_id| {
            let mut id= next_id.borrow_mut();
            let curr_id = *id;
            mp.borrow_mut().insert(curr_id, auction);
            *id += 1;
            Ok(curr_id)
        })
    })
}

#[ic_cdk::update]
fn start(id:u64)->Result<(), String>{
    AUCTION_MAP.with(|mp|{
        let mut map=mp.borrow_mut();
        match map.get(&id) {
            Some(mut auction) => {
                let res=auction.start();
                map.insert(id, auction);
                res
            },
            None => Err("Auction not found".to_string()),
        }
    })
}

#[ic_cdk::update]
fn update(id:u64,new_uri:String)->Result<(), String>{
    AUCTION_MAP.with(|mp|{
        let mut map=mp.borrow_mut();
        match map.get(&id) {
            Some(mut auction) => {
                let res=auction.update(new_uri);
                map.insert(id, auction);
                res
            },
            None => Err("Auction not found".to_string()),
        }
    })
}

#[ic_cdk::update]
fn bid(id:u64,amount:u64)->Result<u64, String>{
    AUCTION_MAP.with(|mp|{
        let mut map=mp.borrow_mut();
        match map.get(&id) {
            Some(mut auction) => {
                let result = auction.bid(amount)?;
                
                map.insert(id, auction);
                Ok(result)
            },
            None => Err("Auction not found".to_string()),
        }
    })
}


#[ic_cdk::update]
fn stop(id: u64) -> Result<(), String> {
    AUCTION_MAP.with(|mp| {
        let mut map = mp.borrow_mut();
        match map.get(&id) {
            Some(mut auction) => {
                let res = auction.stop();
                map.insert(id, auction);
                res
            }
            None => Err("Auction not found".to_string()),
        }
    })
}


ic_cdk::export_candid!();
