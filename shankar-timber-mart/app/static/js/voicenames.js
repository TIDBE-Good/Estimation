// People's names from all over India and the world — used to spell the name the speech engine heard.
// "Canon/alias/alias": an alias is how the name may be heard or written in Tamil letters ("James/Jems").
// Spelling differences that follow rules (th/t, v/w, f/p, ee/i, Pira/Pra …) need no alias: names are compared by sound.
const list = (s) => s.split(/\s+/).filter(Boolean);

// Tamil — pure Tamil and everyday names (the main list in voicedata.js has more)
export const TAMIL = list(`
Aadhavan Aadhira Aathi Abinaya Agalya Agilan Akilan Alagu Alagammai Alamelu Amudhan Amutha Anbalagi Anbumani Anbuselvan Anbuselvi
Annam Arivazhagan Arivumathi Arulmozhi Arulselvan Arulraj Arunmozhi Azhagesan Azhagan Azhagiri Bharani Chellam Chelladurai Chinnappan
Elamaran Elavarasan Ezhilan Ezhilarasi Ezhilmathi Ezhumalai Iniya Inba Inbavalli Ilakkiya Ilamaran Ilampirai Ilavarasan Ilavarasi
Isaivani Isakki Kaathir Kalaiarasan Kalaiarasi Kalaimagal Kalaivanan Kamalakannan Kanimozhi Kannagi Kanmani Karkuzhali Kathirvelan
Kayalvizhi Kodhai Kumaran Kumari Kuzhali Madhivanan Maran Malarvizhi Malar Malarkodi Mangai Mangayarkarasi Manimegalai Manimozhi
Mathiyazhagan Mathivanan Meyyappan Mullai Muthaiah Muthulakshmi Muthuvel Muthamizh Nedumaran Nedunchezhiyan Nila Nilavan Nithila
Pandiyan Pari Paari Pavalakodi Ponni Ponmani Ponnusamy Poonguzhali Poongothai Poovizhi Pugazh Pugazhendhi Pugazhenthi Sakthivel
Selvamani Sembiyan Sengottaiyan Sengodan Sivagami/Sivakami Jayalalitha/Jayalalithaa Vijayakanth Krishnakumar Sudalaimani Kirubakaran Kirubanandan Kirubai Subramaniam Ramalinga Jhansi Taslima Deeksha Theeksha Sudalai Tamilarasan Tamilarasi Tamilmani Thamarai Thamaraiselvi
Thangam Thangamani Thenmozhi Thilagam Thilagavathi Thirunavukkarasu Thiruvasagam Thooyavan Valarmathi Vanathi Velan Vellaisamy
Vetrivel Vetriselvan Yazhini Yazhinian Mathi Mukilan Nandhan Oviya Kavin Kaviya Kavinaya Kaavya Magizh Magizhan Thendral
Sevvanthi Ilango Arumugasamy Muniyandi Muniyappan Muniswamy Madasamy Mookan Ondiveeran Karuppan Sudalaiyandi Esakki Esakkimuthu
Petchiammal Pechimuthu Sorimuthu Uthaman Veerappan Veeramani Veerasamy Veerabadran Pandidurai Pandiselvi Mariselvam Mariyammal
Ammasi Arjunan Aruna Arunadevi Bhuvaneswari Chandrika Dhanam Gnanam Gnanasekaran Gnanaprakasam Jothi Jothimani Kaliappan Kalimuthu
Kannammal Kasthuri Krishnaveni Lalitha Lingam Lingesan Mahalakshmi Manickam Maragatham Meenatchi/Meenakshi Mookkan Muthammal Nagammal
Nagarajan Nallathambi Neelavathi Palaniappan Panneerselvam Papathi Perumalsamy Ponnammal Pushpa Rajammal Rajalakshmi Rakkammal
Ramayee Rengasamy Rengaraj Rukmani Sakunthala Saroja Sellammal Sengamalam Sinnasamy Sivagnanam Sornam Subbaiah Subbulakshmi Sundaram
Thangaraju Thayammal Valliammal Vasanthi Veerammal Vellaiyammal Yasodha Anjalai Kuppammal Kaveri Kanagavalli Gunavathi Pappammal
Abirami Aarthi Akshaya Ananthi Anuradha Archana Bhavani Bhavya Dharani Dhivya Gokila Harini Hema Ilakiya Janani Jayashree Kanaga
Keerthi Kiruthika Krithika Lavanya Logeshwari Madhumitha Mahalakshmi Manjula Monisha Nandhini Nithya Nivetha Pavithra Poorani
Preethi Ramya Ranjani Ranjitha Roja Sandhiya Sangavi Saranya Sasikala Sathya Shobana Sivaranjani Sneha Sowmiya Srimathi Subha
Sudha Sujitha Swetha Thamizhselvi Uma Vaishnavi Vanaja Vennila Vidhya Yogalakshmi Yuvarani Anandhi Brindha Kalai Kalaiselvi
Aravindan Arokiasamy Ashokan Balamurali Balasundaram Boopathi Chinnadurai Devendran Dhamodharan Dhandapani Durairaj Elumalai
Ganapathi Gnanavel Gunasekar Iyyappan Jeyakumar Jeyaraj Kalimuthu Kamalakannan Kandhasamy Kannaiyan Kasinathan Kathiresan
Kumarasamy Loganathan Madhavan Manickavasagam Marimuthu Mohanraj Murugaiyan Muthukrishnan Muthupandi Nagendran Natraj Neelakandan
Palanivel Pandurangan Paramasivan Periyasamy Ponnurangam Rajagopal Rajamani Ramadoss Ramanathan Ramu Rangasamy Rangarajan Ravindran
Sakthivel Saminathan Sampath Sankaralingam Sarathkumar Sekaran Selvaganesh Sethuraman Shanmugasundaram Sivakumaran Soundararajan
Sowrirajan Srinivasan Subbiah Subburaj Sundaramoorthy Thambidurai Thangadurai Thirumalai Thirumoorthy Thiyagarajan Ulaganathan
Vaithiyanathan Vairamuthu Varadharajan Veeramuthu Velayutham Venugopal Vijayan Vinayagam Viswanathan Yuvan Dhinakaran Harikrishnan
Kumaraguru Senthamizh Sivabalan Mathiyalagan Thirunavukarasu Balaji Bala Balu Bhuvanesh Dhayalan Elango Gopinath Hariprasad
Jagadeesan Jayachandran Kalaimani Karthikraja Kishorekumar Maheshwaran Muralidharan Navaneethan Prabhakaran Prabu Rajavel Sabari
Sabarinathan Santhosh Saravanakumar Sathishkumar Senthilvel Sivaprakasam Sundaravel Thirumalaisamy Vasudevan Vigneshwaran
Yogeshwaran Ashwath Dharun Dhanvanth Kavinesh Mithran Nithilan Pranav Rithik Sanjeev Tharun Vasanthakumar Yuvanesh Inian
`);

// Kerala
export const KERALA = list(`
Unnikrishnan Unni Sreejith Sreejesh Sreekumar Sreenivasan Sreelakshmi Sreedevi Anoop Biju Shaiju Shibu Saju Sajeev Sajith Sanju
Reji Renjith Ranjith Sunil Suneesh Jithin Jithesh Jijo Jibin Jobin Jomon Shijo Tijo Tinu Bibin Libin Linu Nithin Midhun Mithun
Vineeth Vineesh Vipin Vishnu Akhil Arjun Abhilash Aneesh Anish Ajeesh Ajith Rajeev Rajesh Ratheesh Rathish Sajan Shaji Shibin
Prasanth Pradeep Praveen Haridas Harikumar Gopakumar Radhakrishnan Balachandran Ramachandran Madhusoodanan Krishnadas Achuthan
Kunhikrishnan Kunjumon Kuttan Pappan Velayudhan Narayanankutty Mohanlal Mammootty Dileep Prithviraj Fahad Dulquer Nivin Tovino
Anju Reshma Remya Divya Dhanya Soumya Saumya Sandhya Sreeja Sreeya Sheeja Sheela Shiji Bindu Sindhu Smitha Sajitha Sanitha Sunitha
Anitha Lekha Rekha Asha Usha Nisha Lisha Jisha Ajitha Ambili Aswathy Athira Anagha Anjana Aparna Archana Arya Gopika Kavya Keerthy
Manju Meera Nimisha Parvathy Revathy Shilpa Shyama Sneha Sruthi Thulasi Veena Vidya Nayana Nanditha Malavika Mridula Krishnapriya
Lakshmipriya Ammini Kunjamma Mariamma Annamma Thankamma Kamalakshi Chinnamma Thressiamma Saramma Rosamma Chacko Kurian Varghese
Mathew Mathai Thomas Joy Jose Joseph Tomy Tony Shaju Babu Baby Sabu Saji Sunny Benny Binu Bino Jaison Jaimon Jincy Jiji Jismy
Ouseph Pappachan Paulose Philip Pius Poulose Sebastian Sibi Siby Thampi Varkey Yohannan Abraham Eldho Eapen Itty Kuruvilla Mani
Moideen Kunjalikutty Basheer Jaleel Latheef Majeed Muneer Nazar Noushad Rasheed Riyas Safeer Shafeeq Shameer Shihab Siraj Ummer
`);

// Andhra Pradesh / Telangana
export const TELUGU = list(`
Venkataramana Srinath Srikanth Vamsi Venkatesh Venkat Venkata Venkateswarlu Venkaiah Srinivasa/Seenivasa Srinivas Srinivasulu Satyanarayana Suryanarayana
Ramarao Rao/Rav Naidu Reddy Chowdary Choudary Raju Varma Sastry Sarma Murthy Prasad Prasada Nagarjuna Nagaraju Nageswara Nagesh
Sai Saikumar Saikiran Kiran Kiranmai Sravan Sravani Sirisha Swathi Lavanya Bhargav Bhargavi Chaitanya Chandrasekhar Chiranjeevi
Balakrishna Mahesh Pawan Kalyan Ravi Teja Teja Tarun Tirupathi Tirumala Trivikram Upendra Vamsi Vamshi Varun Vishal Yashwanth
Harsha Harshavardhan Jagan Jaganmohan Kesava Krishna Krishnamurthy Lakshmana Madhu Madhusudhan Mallikarjun Mallesh Naresh Narasimha
Narasimhulu Narendra Neelima Padmavathi Pavani Prasanna Pratap Radhika Raghuram Rajasekhar Ramana Ramakrishna Rambabu Ramesh
Sambasiva Sampath Sandeep Sanjeeva Sekhar Sireesha Sowjanya Sridhar Subbarao Subbareddy Sudheer Sujatha Sumanth Surekha Suresh
Tejaswini Uday Usha Vasavi Vasu Veeraiah Vijayalakshmi Yamini Yadagiri Anjaneyulu Appala Appalanaidu Bhaskar Bhanu Bhanuprakash
Chandrababu Chiranjeevi Dasaradha Durgaprasad Gangadhar Gopichand Haranath Jayaprada Koteswara Kotaiah Lingaiah Mahendra Manohar Nookaraju
Obulesu Pullaiah Rangaiah Rangarao Ravindranath Seshagiri Seshu Siva Sivaji Somaiah Sreenu Seenu Thirupal Vijayendra Yadaiah
Anusha Bhavani Deepthi Divyasri Gayatri Haritha Hima Jyothi Kalyani Keerthana Madhavi Mounika Navya Pallavi Pranitha Ramya Rani
Sahithi Samantha Sindhuja Sneha Soumya Spandana Sravya Supriya Swapna Tejasri Varalakshmi Vennela Ankitha Akhila Alekhya Bhagya
`);

// Karnataka
export const KANNADA = list(`
Manjunath Manju Raghavendra Rakshitha Rakshith Siddaramaiah Siddaraju Siddalingaiah Siddappa Puneeth Yash Sudeep Darshan Upendra
Shivakumar Shivaraj Shivanna Shivaprasad Basavaraj Basavanna Basappa Channabasappa Channappa Mallappa Mallikarjuna Nagaraja Nagappa
Ningappa Hanumanthappa Hanumantha Huchappa Lingaraj Lingappa Gowda Gowdru Deve Devegowda Kumaraswamy Yediyurappa Bommai Shettar
Hegde Shetty Kamath Bhat Rao Pai Prabhu Kini Nayak Naik Poojary Salian Kotian Bangera Suvarna Amin Acharya Upadhyaya Holla Kudva
Anand Ashwini Bharathi Chaithra Chandana Deepa Girish Guru Harish Jagadish Kavitha Keshava Lokesh Madhu Mahantesh Nandini Navya
Pallavi Prajwal Pramod Prashanth Praveen Raghu Rajeshwari Ravikiran Roopa Sahana Sangeetha Shruthi Shwetha Sindhu Sowmya Suma
Sumanth Sunanda Supritha Suraj Tejas Vani Veena Vinay Vinutha Yashaswini Yamuna Chethan Darshini Divakar Gangadhara Harshitha
Kiran Kishore Mamatha Manasa Nagaveni Nethra Pavithra Prakruthi Rashmi Rekha Savitha Shilpa Sudha Sunitha Thanuja Vidya
`);

// North India, Maharashtra, Gujarat, Bengal, Punjab, Odisha and more
export const NORTH = list(`
Rahul Rohit Rohith Amit Ankit Ankita Ankur Anurag Arjun Aryan Ayush Akash Aakash Abhishek Abhinav Aditya Ajay Akshay Aman Amar
Anand Anil Anuj Arpit Ashish Ashutosh Atul Bharat Chetan Deepak Dev Devendra Dhruv Dinesh Gaurav Gautam Harsh Hemant Himanshu
Ishaan Jatin Jay Kapil Karan Kartik Kunal Lalit Manish Manoj Mayank Mohit Mukesh Naveen Neeraj Nikhil Nitin Nitish Pankaj Paras
Pawan Piyush Pradeep Pranav Prashant Prateek Pratik Puneet Rajat Rajeev Rajiv Rakesh Raman Ranveer Ravi Rishabh Rishi Ritesh Rohan
Sachin Sahil Sameer Sandeep Sanjay Sanjeev Saurabh Shivam Shubham Siddharth Sudhir Sumit Sunil Suraj Tarun Tushar Uday Utkarsh
Varun Vikas Vikram Vinay Vineet Virat Vishal Vivek Yash Yogesh Shashank Shekhar Shailesh Sharad Shyam Girish Hitesh Jitendra
Kamlesh Lokesh Mahendra Narendra Nilesh Omprakash Prakash Pramod Rajendra Rajnish Ramesh Satish Shailendra Subhash Sudhanshu
Surendra Surender Upendra Vijendra Virendra Yogendra Dharmendra Gajendra Jaipal Jagdish Kishan Lakhan Laxman Madan Mahavir Manohar
Naresh Om Prem Radhe Ramprasad Shiv Shivraj Suresh Trilok Umesh Vinod Yadav Sharma Verma Gupta Agarwal Aggarwal Bansal Goyal Jain
Mehta Shah Patel Desai Joshi Kulkarni Deshpande Patil Pawar Jadhav Shinde Chavan Gaikwad More Kadam Mishra Tiwari Tripathi
Pandey Dubey Dwivedi Chaturvedi Shukla Srivastava Saxena Mathur Kapoor Khanna Malhotra Arora Bhatia Chopra Kohli Sethi Sood Tandon
Thakur Chauhan Rathore Rajput Solanki Yadav Kumar Singh Prasad Choudhary Chaudhary Rawat Negi Bisht Rana Bose Banerjee Chatterjee
Mukherjee Ghosh Das Dutta Sen Roy Saha Paul Biswas Chakraborty Bhattacharya Ganguly Majumdar Mondal Sarkar Sourav/Saurav Subrata
Debashish Arnab Abhijit Anirban Partha Pritam Sayan Soumya Tanmoy Sourav Indranil Mohapatra Mohanty Panda Patnaik Sahoo Nayak
Gurpreet Harpreet Harjeet Jaspreet Manpreet Simran Navjot Kuldeep Jaswinder Sukhwinder Baljit Amrit Gurmeet Paramjit Ranjit
Aarav Vihaan Advik Kabir Reyansh Ayaan Atharv Arnav Shaurya Rudra Krish Ansh Dhairya Advait Vivaan Aarush Ishan Aadi Kian
Aaradhya Ananya Anika Avni Diya Ira Kiara Myra Navya Pari Pihu Riya Saanvi Sara Siya Tara Vanya Aditi Akanksha Anjali Ankita
Anushka Bhavna Deepika Divya Ekta Garima Isha Jyoti Kajal Kavita Khushi Komal Kriti Madhuri Mansi Megha Mehak Muskan Neha Nidhi
Nikita Nisha Pallavi Pooja Poonam Prachi Pragya Preeti Priyanka Rachna Radhika Rashmi Ritu Ruchi Sakshi Sapna Shalini Shikha
Shilpa Shivani Shraddha Shreya/Sreya Shruti Shweta Sonal Sonam Sonia Sunita Swati Tanvi Tanya Trisha Urvashi Vandana Varsha
Vidya Yamini Aishwarya Alia Kareena Katrina Madhubala Rekha Sridevi Hema Jaya Kangana Priyanka Rani Juhi Rakhi Sushma Sushmita
Sudha Usha Kamla Shanti Savitri Sarla Saroj Santosh Sheela Leela Geeta Seema Reena Meena Veena Neelam Mamta Anita Babita Rekha
`);

// Muslim names (Arabic, Urdu, Persian origin), across India and the world
export const MUSLIM = list(`
Mohammed/Mohamed/Muhammad/Mohammad/Mugamathu/Mohamadu Ahmed/Ahmad/Ahamed/Ahamad/Agamadhu/Agamathu Abdul Abdullah Abu Abubakar
Ali Asif Ashraf Arif Ayub Aziz Akbar Anwar Ansar Ansari Amjad Aslam Azhar Azharuddin/Asarudheen Ameen Amir Aamir Atif Ayaan Ayan
Bilal Basheer Basha Badruddin Faisal Farhan Faheem Fahad Farooq Feroz Firoz Gani Ghouse Hafeez Hakim Hamid Hamza Haneef Haris
Hassan/Hasan Hussain/Husain/Hussein/Usen/Hussen Hyder Haider Ibrahim Idris Ilyas Imran Inayat Iqbal Irfan Ismail Ishaq Jabbar
Jafar Jalal Jamal Jameel Javed Junaid Kabeer Kadar Kader Khader Kalam Kareem/Karim Kasim Khalid Khaleel Khan Liyakath Mahmood
Majid Mansoor Masood Mehboob Mohideen Moideen Mubarak Mujeeb Mukhtar Munir Mushtaq Mustafa Nadeem Naseer/Nazeer/Nazir Naushad
Nawaz Nizam Noor Nooruddin Omar/Umar Owais Parvez Qadir Qasim Rafi Rafiq Rahim/Raheem Rahman Rashid Rasheed Rauf Rehan Riyaz
Rizwan Sadiq Safeer Saif Saleem/Salim Salman Sameer Sarfaraz Shabbir Shafi Shahid Shahul Shakeel Shameem Sharif Shaukat Sheikh
Shoaib Siddiq Sikandar Sirajuddin Sohail Sulaiman Suleman Syed/Saiyath/Sayyad/Saiyad Tahir Talha Tariq Taufiq Tausif Usman Wahid Waseem Yaseen Yasin
Yousuf/Yusuf/Yoosuf/Yusup Zahid Zahir Zaid Zakir/Jakir Zameer Zubair/Jubair Zulfikar Zeeshan Sheriff Shahjahan Jahangir Aurangzeb
Ayesha/Ayisha/Aisha Fathima/Fatima/Pathima Khadija Mariyam/Maryam Zainab/Jainab Safiya Sameena Shabana Shabnam Shahana Shahida
Shaheen Shamina Sharmila Asma Afreen Afsana Alina Amina Anisa Aysha Banu Begum Bushra Farah Farida Farzana Firdous Habeeba Haseena
Hajira Hameeda Jameela Jasmine Kausar Laila Mehrunnisa Mumtaz Nafisa Nasreen Nazia Nazreen Nilofar Noorjahan Parveen Rabia Rahima
Reshma Rizwana Rukhsana Ruksana Rubina Saba Sabina Sadia Saira Sajida Salma Sana Sanya Shabeena Shagufta Shazia Sultana Tabassum
Tahira Yasmin Zarina Zeenath Zohra Zoya Sumaiya Hafsa Rumana Ashiq Asik Ashik Nowshad Riyas Thameem Thowfeeq Kaja Kaja Moinudeen
`);

// Christian names (Indian and world)
export const CHRISTIAN = list(`
Joseph John/Jaan Peter/Peettar James/Jems/Jemes Mary/Meri Stephen/Steeban/Stiban/Steven Christopher/Kiristopar/Kristopar
Jennifer/Jenifar/Jenifer Arokiaraj/Arokkiyaraj Arokiasamy Anthony/Anthoni/Andony Francis/Piranjis/Piransis/Pransis David/Tevit/Devid
Daniel/Teniyal/Deniyal Michael/Maikkel/Maikel/Mikel George/Jarj/Jorj Robert/Rabart/Robart William/Villiyam Elizabeth/Elisabedh/Elisabeth
Sarah/Sara Grace/Kires/Gires/Kirace Jebakumar/Jebakumaar Jebaraj Jebastin Jeyaseelan Jesudas Jesuraj Jeyapaul Paulraj Paul/Pal/Paal Prabhu
Samuel/Samvel Solomon Simon/Saimon Thomas/Tomas Philip/Pilip Matthew/Mathew/Methyu Mark Luke Andrew/Andru Benjamin/Penjamin
Abraham/Aapiragam Isaac/Isak Jacob/Jakob Moses Aaron Joshua/Josva Caleb Nathaniel Nehemiah Elijah Gabriel Raphael Emmanuel/Immanuel
Christy Christina Cynthia Diana Dorothy Esther/Ester Evangeline Gladys Helen Jacqueline Janet Jasmine Jeba Jeni Jessica Jesintha
Josephine Joyce Judith Juliet Leema Lilly Lydia Margaret Martha Mercy Monica Nancy Nirmala Patricia Pauline Priscilla Rachel Rebecca
Regina Rita Rosaline Rose Ruby Ruth Sharon Sheeba Shirley Sophia/Sofiya Stella Susan Sylvia Teresa Theresa Victoria Vimala Agnes
Alphonse Alex/Alegs Albert Alfred Ambrose Antony Arul Augustine Benedict Bernard Charles Clement/Kilament/Kilement Collins Dennis Dominic Edwin
Edward Felix Fernandez Fernando Frederick Freddy/Fredi Gilbert Godwin Gregory Henry/Henri Herbert Hilary Ignatius Jackson/Jaksan
Jerome Jerry Johnson Jones Justin Kevin/Kevan Lawrence Leo Leon Lourdu Louis Lucas Manuel Marshal Martin Maxwell Melvin Nelson
Oliver Oswald Patrick Pius Prince Ralph Raymond Richard Robin Roland Ronald Rufus Sabastian Sebastian Selvin Silas Stanley Sunny
Thaddeus Vincent Walter Wilson Xavier/Saviour Ezekiel Elvis Edison Calvin Clinton Jeffrey Joel Jonathan Kenneth Mathias Moses
`);

// Common names from around the world
export const WORLD = list(`
Adam Alan Albert Alexander Alice Amelia Amy Andrea Angela Anna Anne Arthur Ava Barbara Ben Brian Bruce Carl Carol Catherine Charlie
Charlotte Chloe Chris Claire Daisy Dan Dave Donald Doris Dylan Edgar Ella Ellie Emily Emma Eric Ethan Eva Evelyn Frank Gary Grace
Hannah Harry Harvey Hugo Ian Isabella Jack Jake Jane Jason Jeff Jessica Jim Joan Joe Julia Julie Karen Kate Katie Kelly Kim
Laura Lauren Leo Liam Lily Linda Lisa Logan Lucy Luke Mark Martha Mason Matt Megan Mia Mike/Maik Mila Molly Nathan Nick Noah Nora
Oliver/Olivar Olivia/Oliviya Oscar Owen Pam Patrick Paula Rachel Ray Rebecca Rick Rob Ron Rosie Ryan Sam Samantha Sandra Scott Sean
Sophie Steve/Steev Susan Ted Thomas Tim Tina Tom Tony Victor Wendy Zoe Carlos Diego Fernando Jorge Jose Juan Luis Maria Mateo Pablo
Pedro Rafael Sofia Isabel Lucia Camila Valentina Gabriel Lorenzo Marco Luca Giulia Francesca Hans Klaus Stefan Sven Lars Ingrid
Pierre Jean Louis Claude Marie Sophie Chantal Ivan Igor Dmitri Natasha Olga Sasha Kenji Hiro Yuki Akira Haruto Sakura Lee Kim
Park Chen Wang Li Zhang Liu Wei Ming Mei Ling Nguyen Somchai Ahmad Omar Hassan Youssef Layla Nour Mehmet Emre Elif Ayse
Kwame Kofi Amara Chidi Ngozi Tunde Zara Leila Yara Dariush Cyrus Shirin Ravi Raj Priya Anil Sunita Sanjay Deepak Neil Nina
`);

export const ALL = [...TAMIL, ...KERALA, ...TELUGU, ...KANNADA, ...NORTH, ...MUSLIM, ...CHRISTIAN, ...WORLD];
